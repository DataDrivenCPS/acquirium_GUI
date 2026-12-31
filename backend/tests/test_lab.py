from datetime import datetime
from types import SimpleNamespace
import openpyxl
import pytest
import acquirium_gui.timeseries as timeseries
from acquirium_gui.lab import collect, detection_limit, import_workbook, lab_check, lab_samples, tables
from plant import Plant, at, every_minute, site, stream

COLUMN = {"unit": "urn:mgl", "unit_name": "mg/L", "quantity_kind": "urn:mass"}
PROFILE = site(
    locations=[{"id": "influent", "label": "Influent"}, {"id": "baf", "label": "BAF"}],
    parameters=[{"id": "toc", "label": "TOC"}, {"id": "ammonia", "label": "Ammonia"}],
    lab={"source_id": "lab", "uri": "urn:lab-", "time": "When", "place": "Code", "skip": ["TEST"], "tolerance_percent": 4,
         "places": {"INF": {"location": "influent"}, "INF-B": {"location": "influent"}, "BAF": {"location": "baf"}},
         "columns": {"TOC": {"parameter": "toc", **COLUMN}, "TOC-COMB": {"parameter": "toc", **COLUMN}, "NH3": {"parameter": "ammonia", **COLUMN}},
         "multiplexers": [{"signal": "shared", "parameter": "toc", "since": "2026-09-01T00:00", "valves": {"v1": "influent", "v2": "baf"}}]})
WHEN = datetime(2026, 9, 1, 8)

# Asserts that each table of a sheet is read by its own headings.
# Fixes: a real sheet changes the order of its columns partway down, so TOC was read from the nitrogen column
@pytest.mark.fast
def test_a_second_heading_changes_the_columns():
    rows = [("Code", "When", "NH3", "TOC"), ("INF", WHEN, 0.3, 10.0), (None,) * 4, ("Code", "When", "TOC-COMB", "NH3"), ("BAF", WHEN, 8.0, 0.1)]
    assert tables(rows, PROFILE.lab) == [{"Code": "INF", "When": WHEN, "NH3": 0.3, "TOC": 10.0}, {"Code": "BAF", "When": WHEN, "TOC-COMB": 8.0, "NH3": 0.1}]

# Asserts that replicates become their mean, that a result under the detection limit stays text, and that what is
# left out is counted with the reason
@pytest.mark.fast
def test_collect():
    samples = [{"Code": "INF", "When": WHEN, "TOC": 10.0, "NH3": "< 0.20"}, {"Code": "INF-B", "When": WHEN, "TOC": 12.0},
               {"Code": "TEST", "When": WHEN, "TOC": 99.0}, {"Code": "???", "When": WHEN, "TOC": 1.0}, {"Code": "BAF", "When": "soon", "TOC": 1.0}]
    results, left = collect(samples, PROFILE.lab)
    assert {(place.location, parameter): list(times.values()) for (place, parameter), times in results.items()} == {("influent", "toc"): [11.0], ("influent", "ammonia"): ["<0.20"]}
    assert left == {"TEST: skipped by the site profile": 1, "???: not in the site profile": 1, "BAF: no readable time": 1}

@pytest.mark.fast
def test_detection_limit():
    assert [detection_limit(value) for value in ("<0.20", "<", "0.2", 0.2, None)] == [0.2, None, None, None, None]

# Asserts that an import declares a stream for each place and parameter, marked as lab data, and stores its results;
# a dry run stores nothing
@pytest.mark.fast
def test_import(tmp_path):
    book = openpyxl.Workbook()
    for row in [("Code", "When", "NH3", "TOC"), ("INF", WHEN, "<0.20", 10.0)]:
        book.active.append(row)
    book.save(tmp_path / "lab.xlsx")
    streams, rows = [], {}
    acq = SimpleNamespace(register_streams=streams.extend, insert_timeseries=lambda source, name, readings: rows.update({name: readings}))
    assert import_workbook(acq, PROFILE, tmp_path / "lab.xlsx", dry_run=True)["streams"] == {"Influent ammonia (lab)": 1, "Influent TOC (lab)": 1}
    assert not streams and not rows
    import_workbook(acq, PROFILE, tmp_path / "lab.xlsx")
    assert {(one["property_uri"], one["label"], one["data_source"]) for one in streams} == {("urn:lab-influent-toc", "Influent TOC (lab)", "Lab"), ("urn:lab-influent-ammonia", "Influent ammonia (lab)", "Lab")}
    assert rows == {"influent-toc": [(at(8), 10.0)], "influent-ammonia": [(at(8), "<0.20")]}

def results(location, parameter="toc"):
    return stream(f"lab-{location}-{parameter}", label=f"{location} (lab)", location=location, parameter=parameter, lab=True)

def verdicts(monkeypatch, readings, streams):
    plant = Plant(readings)
    monkeypatch.setattr(timeseries, "_post", plant.post)
    rows = lab_check(plant.acq, PROFILE, streams, at(0), at(24))["rows"]
    return [(row["lab_label"], row["sensor_label"], row["verdict"], row["off_percent"]) for row in rows]

# Asserts the four things a sensor can be against the lab: within the tolerance, off, held at one value, or silent
@pytest.mark.fast
@pytest.mark.parametrize("sensor, verdict", [
    (every_minute(0, 24, lambda hour: 9.7 + hour % 0.1), "ok"), (every_minute(0, 24, lambda hour: 7.0 + hour % 0.1), "off"),
    (every_minute(0, 24, 7.5), "held"), ([], "no reading")])
def test_verdicts(monkeypatch, sensor, verdict):
    found = verdicts(monkeypatch, {"lab-influent-toc": [(at(8), 10.0)], "s": sensor}, [results("influent"), stream("s", location="influent", parameter="toc")])
    assert [(row[1], row[2]) for row in found] == [("s", verdict)]
    assert (found[0][3] is not None) == (verdict in ("ok", "off"))

# Asserts that a result under the detection limit is not turned into a percentage
@pytest.mark.fast
def test_below_detection(monkeypatch):
    found = verdicts(monkeypatch, {"lab-influent-toc": [(at(8), "<0.5")], "s": every_minute(0, 24, lambda hour: hour)}, [results("influent"), stream("s", location="influent", parameter="toc")])
    assert found == [("influent (lab)", "s", "below detection", None)]

# Asserts that a shared analyzer is held against the place whose valve was open when the sample was taken, and that
# for the other places their own stream is looked at
@pytest.mark.fast
def test_shared_analyzer(monkeypatch):
    readings = {"lab-influent-toc": [(at(8), 10.0)], "lab-baf-toc": [(at(8), 9.0)], "own": every_minute(0, 24, 0.0),
                "shared": every_minute(0, 24, lambda hour: 8.0 + hour % 0.1), "v1": every_minute(0, 12, "ON") + every_minute(12, 24, "OFF"),
                "v2": every_minute(0, 12, "OFF") + every_minute(12, 24, "ON")}
    found = verdicts(monkeypatch, readings, [results("influent"), results("baf"), stream("own", location="baf", parameter="toc"), stream("shared"), stream("v1"), stream("v2")])
    assert [row[:3] for row in found] == [("baf (lab)", "own", "held"), ("influent (lab)", "shared", "off")]

# Asserts that the samples for the plot keep their own time, and say when they are a detection limit
@pytest.mark.fast
def test_samples(monkeypatch):
    plant = Plant({"x": [(at(1), 5.0), (at(2), "<0.20"), (at(30), 6.0)]})
    monkeypatch.setattr(timeseries, "_post", plant.post)
    assert lab_samples(plant.acq, ["urn:x"], at(0), at(24)) == {"urn:x": [
        {"time": at(1).isoformat(), "value": 5.0, "below": False}, {"time": at(2).isoformat(), "value": 0.2, "below": True}]}
