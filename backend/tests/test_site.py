from pathlib import Path
from types import SimpleNamespace
import pytest
from acquirium_gui.site import EMPTY, SiteError, View, choices, load_site, named, view_points
from plant import site, stream

PROFILES = sorted((Path(__file__).resolve().parent.parent / "sites").glob("*.toml"))
PROFILE = site(
    name_predicate="urn:name", number=r"-C(\d)\b", hide=["^Set "],
    locations=[{"id": "influent", "label": "Influent", "match": ["^INF-"]}, {"id": "baf", "label": "BAF", "match": ["^BAF"]}],
    parameters=[{"id": "toc", "label": "TOC", "match": ["TOC"]}, {"id": "flow", "label": "Flow", "match": [r"Flow \(GPM"]},
                {"id": "valves", "label": "Valves", "detail": True, "match": ["Valve"]}],
    signals={"INF-Odd (psi)": {"label": "Influent pressure"}},
    lab={"source_id": "lab", "uri": "urn:p/lab-", "time": "When", "place": "Code", "places": {"A": {"location": "baf", "number": 2}},
         "columns": {"TOC": {"parameter": "toc", "unit": "u", "unit_name": "mg/L", "quantity_kind": "k"}}})

def raw(point, label, **fields):
    return {"point": point, "label": label, "described": True, "data_source": None, "processes": [], "substance": None,
            "quantity_kind": None, "flow_position": None, **fields}

def acq(names):
    return SimpleNamespace(client=SimpleNamespace(sparql_query=lambda query: {"rows": names}, compact_uri=lambda uri: uri.replace("urn:p/", "p:")))

def labels(names, streams, profile=PROFILE):
    return {stream["point"]: stream for stream in named(acq(names), profile, streams)}

# Asserts that a stream is named after its place, unit number and parameter, found by its name in the control system
@pytest.mark.fast
def test_names_are_the_operators():
    found = labels([["urn:p/a", "INF-TOC (ppm)"], ["urn:p/b", "BAF-C4 Flow (GPM)"]],
                   [raw("p:a", "conn x to y toc ppm"), raw("p:b", "conn baf 4 proportional valve to junction flow")])
    assert (found["p:a"]["label"], found["p:a"]["unit_name"], found["p:a"]["model_label"]) == ("Influent TOC", "ppm", "conn x to y toc ppm")
    assert (found["p:b"]["label"], found["p:b"]["location"], found["p:b"]["number"], found["p:b"]["parameter"]) == ("BAF 4 flow", "baf", 4, "flow")

# Asserts that a single valve keeps what tells it from the others, without the codes of the control system
@pytest.mark.fast
def test_equipment_detail_keeps_its_own_name():
    assert labels([["urn:p/a", "BAF-C1 Air Scour Valve State"]], [raw("p:a", "x")])["p:a"]["label"] == "BAF 1 air scour valve"

# Asserts that a label given in the profile wins, that setpoints are hidden, and that an unknown signal keeps its name
@pytest.mark.fast
def test_overrides_hidden_and_unknown():
    found = labels([["urn:p/a", "INF-Odd (psi)"], ["urn:p/b", "Set INF-TOC (ppm)"], ["urn:p/c", "Mystery (V)"]],
                   [raw("p:a", "x"), raw("p:b", "y"), raw("p:c", "z")])
    assert found["p:a"]["label"] == "Influent pressure"
    assert found["p:b"]["hidden"] and not found["p:a"]["hidden"]
    assert found["p:c"]["label"] == "Mystery" and found["p:c"]["location"] is None

# Asserts that two streams never read the same: both then carry their name in the control system
@pytest.mark.fast
def test_same_labels_are_told_apart():
    found = labels([["urn:p/a", "INF-TOC (ppm)"], ["urn:p/b", "INF-TOC-2 (ppm)"]], [raw("p:a", "x"), raw("p:b", "y")])
    assert {stream["label"] for stream in found.values()} == {"Influent TOC [INF-TOC]", "Influent TOC [INF-TOC-2]"}

# Asserts that a stream of lab results is placed by its identifier and says that it is from the lab
@pytest.mark.fast
def test_lab_streams():
    found = labels([], [raw("p:lab-baf-2-toc", "whatever", data_source="Lab")])["p:lab-baf-2-toc"]
    assert (found["label"], found["location"], found["number"], found["parameter"], found["unit_name"]) == ("BAF 2 TOC (lab)", "baf", 2, "toc", "mg/L")
    assert found["lab"] and not found["hidden"]

# Asserts that a plant without a profile still has places (in the order of the flow) and parameters, from its model
@pytest.mark.fast
def test_fallback_to_the_plant_model():
    streams = named(None, EMPTY, [
        raw("p:a", "a", processes=["watr:Process-ReverseOsmosis"], quantity_kind="quantitykind:Pressure", flow_position=9),
        raw("p:b", "b", processes=["watr:Process-Ozonation"], substance="watr:Constituent-DissolvedOxygen", flow_position=2)])
    offered = choices(EMPTY, streams)
    assert [place["label"] for place in offered["locations"]] == ["Ozonation", "Reverse osmosis"]
    assert [parameter["label"] for parameter in offered["parameters"]] == ["Dissolved oxygen", "Pressure"]
    assert streams[0]["label"] == "a"

# Asserts that a ready-made view picks what the page picks: its parameters, at its places or everywhere, without hidden streams
@pytest.mark.fast
def test_the_points_of_a_view():
    streams = [stream("a", location="influent", parameter="toc"), stream("b", location="baf", parameter="toc"), stream("c", location="baf", parameter="flow"),
               stream("d", location="uf", parameter="flow"), stream("e", location="baf", parameter="flow", hidden=True), stream("f", parameter="toc")]
    view = View.model_validate({"label": "x", "pick": [{"parameter": "toc"}, {"parameter": "flow", "locations": ["baf"]}]})
    assert view_points(view, streams) == ["urn:a", "urn:b", "urn:c"]

# Asserts that each profile in sites/ (the example, and that of a plant kept there) loads, and that what its rules
# and views name exists in it
@pytest.mark.fast
@pytest.mark.parametrize("path", PROFILES, ids=lambda path: path.stem)
def test_the_profiles_are_sound(path):
    profile = load_site(path)
    places, kinds = {place.id for place in profile.locations}, {parameter.id for parameter in profile.parameters}
    for view in profile.views:
        for pick in view.pick:
            assert pick.parameter in kinds and set(pick.locations) <= places
    assert {column.parameter for column in (profile.lab.columns.values() if profile.lab else [])} <= kinds
    assert len({rule.id for rule in profile.rules}) == len(profile.rules)

# Asserts that a profile with a typo, an unknown place or no file is refused with the reason
@pytest.mark.fast
@pytest.mark.parametrize("text, reason", [("nmae = 'x'", "nmae"), ("[signals.'A']\nlocation = 'nowhere'", "nowhere"), ("name =", "cannot be used")])
def test_bad_profiles(tmp_path, text, reason):
    path = tmp_path / "site.toml"
    path.write_text(text)
    with pytest.raises(SiteError, match=reason):
        load_site(path)
    with pytest.raises(SiteError, match="Cannot read"):
        load_site(tmp_path / "missing.toml")
