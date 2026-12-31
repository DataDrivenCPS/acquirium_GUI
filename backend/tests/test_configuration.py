import pytest
import acquirium_gui.configuration as configuration_code
import acquirium_gui.timeseries as timeseries
from acquirium_gui.configuration import configuration
from plant import Plant, at, every_minute, site, stream

PARTS = [{"label": "Ozone", "level": "power"},
         {"label": "GAC", "units": [{"label": "1", "signal": "gac-1", "above": 0.2}, {"label": "2", "signal": "gac-2", "above": 0.2}]},
         {"label": "UV", "units": [{"signal": "lamp", "state": ["ON"]}]}]
STREAMS = [stream("power", unit_name="%"), stream("gac-1"), stream("gac-2"), stream("lamp"), stream("beat"),
           stream("Set flow", unit_name="GPM"), stream("Set by itself")]
ALL_DAY = {"power": [(at(0), 20.0), (at(47), 20.0)], "gac-1": every_minute(0, 48, 1.0), "gac-2": every_minute(0, 48, 1.0), "lamp": [(at(0), "ON"), (at(47.99), "ON")]}

def found(monkeypatch, start=0, end=48, notes=(), profile=None, **readings):
    plant = Plant({**ALL_DAY, **readings})
    monkeypatch.setattr(timeseries, "_post", plant.post)
    monkeypatch.setattr(configuration_code, "read_notes", lambda site: sorted(notes))
    return configuration(plant.acq, site(configuration={"parts": PARTS, "settings": ["^Set "], "leave_out": ["itself$"], **(profile or {})}, gaps={"signal": "beat"}), STREAMS, at(start), at(end))

def said(answer):
    return [(change["time"], [(item["label"], item["from"], item["to"]) for item in change["items"]]) for change in answer["changes"]]

# Asserts that nothing is a change while everything runs as it did, up to both edges of the window
@pytest.mark.fast
def test_nothing_changed(monkeypatch):
    answer = found(monkeypatch)
    assert answer["changes"] == []
    assert [row["label"] for part in answer["parts"] for row in part["rows"]] == ["Ozone", "GAC 1", "GAC 2", "UV"]
    assert all(len(row["spans"]) == 1 for part in answer["parts"] for row in part["rows"])
    assert answer["parts"][0]["rows"][0]["spans"] == [{"start": at(0).isoformat(), "end": at(48).isoformat(), "text": "20 %"}]

# Asserts that what changes at about the same time is one change, in words, and that another one later is its own
@pytest.mark.fast
def test_changes_together(monkeypatch):
    answer = found(monkeypatch, power=[(at(0), 20.0), (at(10), 50.0), (at(40), 0.0)], lamp=[(at(0), "ON"), (at(10.2), "OFF"), (at(47.99), "OFF")],
                   **{"gac-2": every_minute(0, 10.1, 1.0) + every_minute(10.1, 48, 0.0)})
    assert said(answer) == [(at(10).isoformat(), [("Ozone", "20 %", "50 %"), ("GAC", "all 2", "1"), ("UV", "in use", "off")]),
                            (at(40).isoformat(), [("Ozone", "50 %", "off")])]
    assert answer["changes"][0]["items"][1]["points"] == ["urn:gac-1", "urn:gac-2"]

# Asserts that a stop shorter than the profile's hours is no change, and neither is a level that was put back soon
@pytest.mark.fast
def test_short_stops(monkeypatch):
    stopped = every_minute(0, 20, 1.0) + every_minute(20, 21.5, 0.0) + every_minute(21.5, 48, 1.0)
    readings = {"gac-1": stopped, "power": [(at(0), 20.0), (at(5), 0.0), (at(6), 20.0), (at(47), 20.0)]}
    assert said(found(monkeypatch, **readings)) == []
    assert len(said(found(monkeypatch, profile={"settle_hours": 0.5}, **readings))) == 4

# Asserts that a stretch in which nothing was recorded is no stop, and is given to be shown
@pytest.mark.fast
def test_a_gap_is_not_a_stop(monkeypatch):
    split = lambda value: every_minute(0, 10, value) + every_minute(20, 48, value)
    answer = found(monkeypatch, beat=split(1.0), **{"gac-1": split(1.0), "gac-2": split(1.0)})
    assert said(answer) == []
    assert [(gap["start"], gap["end"]) for gap in answer["gaps"]] == [(at(10 - 1 / 60).isoformat(), at(20).isoformat())]

# Asserts that data that ends before the window does is not taken as everything being switched off
@pytest.mark.fast
def test_data_that_ends(monkeypatch):
    readings = {"gac-1": every_minute(0, 30, 1.0), "gac-2": every_minute(0, 30, 1.0), "lamp": [(at(0), "ON"), (at(29.9), "ON")]}
    answer = found(monkeypatch, end=72, **readings)
    assert answer["changes"] == []
    assert answer["parts"][1]["rows"][0]["spans"][0]["end"] == at(30).isoformat()

# Asserts that of units that take turns only their number matters
@pytest.mark.fast
def test_units_that_take_turns(monkeypatch):
    first, second = every_minute(0, 24, 1.0) + every_minute(24, 48, 0.0), every_minute(0, 24, 0.0) + every_minute(24, 48, 1.0)
    turns = {"parts": [{**PARTS[1], "take_turns": True}]}
    assert said(found(monkeypatch, profile=turns, **{"gac-1": first, "gac-2": second})) == []
    assert said(found(monkeypatch, profile=turns, **{"gac-1": first})) == [(at(24).isoformat(), [("GAC", "2 of 2", "1 of 2")])]
    assert said(found(monkeypatch, **{"gac-1": first, "gac-2": second})) == [(at(24).isoformat(), [("GAC", "1", "2")])]

# Asserts that a setting that a person changed is a change, with its unit; that a value that stood for a moment is not; and
# that a setting the profile leaves out, or that moves all the time, is not one either
@pytest.mark.fast
def test_settings(monkeypatch):
    steps = [(at(0), 5.0), (at(12), 4.8), (at(12.01), 4.5), (at(30), 100.0), (at(30.01), 4.5), (at(47), 4.5)]
    answer = found(monkeypatch, **{"Set flow": steps, "Set by itself": [(at(0), 1.0), (at(24), 2.0)]})
    assert said(answer) == [(at(12.01).isoformat(), [("Set flow", "5 GPM", "4.5 GPM")])]
    assert answer["changes"][0]["items"][0]["kind"] == "setting"
    restless = [(at(hour / 20), float(hour % 7)) for hour in range(900)]
    assert said(found(monkeypatch, **{"Set flow": restless})) == []

# Asserts that a change comes with the notes nearest to it, in the order they were written
@pytest.mark.fast
def test_notes_around_a_change(monkeypatch):
    notes = [(at(1), "long before"), (at(9.5), "will switch"), (at(10.1), "switched"), (at(10.2), "all good"), (at(12), "lunch"), (at(13.9), "went home"), (at(20), "long after")]
    [change] = found(monkeypatch, notes=notes, power=[(at(0), 20.0), (at(10), 50.0)])["changes"]
    assert [note["text"] for note in change["notes"]] == ["will switch", "switched", "all good", "lunch"]
    assert change["notes"][0]["time"] == at(9.5).isoformat()
