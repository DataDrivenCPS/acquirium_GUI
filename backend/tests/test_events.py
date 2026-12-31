from datetime import timedelta
import pytest
import acquirium_gui.events as events
from acquirium_gui.events import event_context, find_events, merged, overlap, recording_gaps, without
from plant import Plant, at, every_minute, site, stream

HOUR = timedelta(hours=1)

@pytest.fixture
def plant(monkeypatch):
    """Makes a plant from its readings and lets events.py read it."""
    def make(**readings):
        made = Plant(readings)
        monkeypatch.setattr(events, "read_timeseries", made.read)
        return made
    return make

def rule(*conditions, **fields):
    return {"id": "r", "label": "Rule", "conditions": list(conditions), **fields}

def spans(plant, profile, names, start=0, end=24):
    found = find_events(plant.acq, profile, [stream(name) for name in names], at(start), at(end))
    return [(event["rule"], event["start"], event["end"]) for event in found["events"]], found

@pytest.mark.fast
def test_span_arithmetic():
    a, b, c, d = at(0), at(1), at(2), at(3)
    assert overlap([(a, c)], [(b, d)]) == [(b, c)]
    assert overlap([(a, b)], [(b, c)]) == []
    assert without([(a, d)], [(b, c)]) == [(a, b), (c, d)]
    assert without([(a, b)], [(a, d)]) == []
    assert merged([(a, b), (c, d)], HOUR) == [(a, d)]
    assert merged([(a, b), (c, d)], HOUR / 2) == [(a, b), (c, d)]

# Asserts that a state is on from the change into it to the next change, and that other words of the column do not count
@pytest.mark.fast
def test_state_rule(plant):
    made = plant(power=every_minute(0, 5, "AC") + every_minute(5, 6, "BATTERY") + every_minute(6, 10, "OPEN"))
    found, _ = spans(made, site(rules=[rule({"signal": "power", "state": ["BATTERY"]})]), ["power"])
    assert found == [("r", at(5).isoformat(), at(6).isoformat())]

# Asserts that a limit counts in means, that a short breach is left out, and that near ones are one event
@pytest.mark.fast
def test_limit_rule(plant):
    pressure = every_minute(0, 24, lambda hour: 25.0 if 2 <= hour < 3 or 3.5 <= hour < 5 or 10 <= hour < 10.05 else 5.0)
    profile = site(rules=[rule({"signal": "p", "above": 20}, minutes=10, merge_minutes=60)])
    found, answer = spans(plant(p=pressure), profile, ["p"])
    assert found == [("r", at(2).isoformat(), at(5).isoformat())]
    assert answer["events"][0]["detail"] == "p up to 25"

# Asserts that a rule with two conditions is only on while both hold
@pytest.mark.fast
def test_all_conditions_together(plant):
    made = plant(valve=every_minute(0, 4, "ON") + every_minute(4, 8, "OFF"), flow=every_minute(0, 8, lambda hour: 0.0 if hour >= 2 else 6.0))
    profile = site(rules=[rule({"signal": "valve", "state": ["ON"]}, {"signal": "flow", "below": 1})])
    assert spans(made, profile, ["valve", "flow"])[0] == [("r", at(2).isoformat(), at(4).isoformat())]

# Asserts that a rule about a signal the plant does not have is left out, and does not stop the others
@pytest.mark.fast
def test_unknown_signal(plant):
    made = plant(power=every_minute(0, 2, "BATTERY"))
    profile = site(rules=[rule({"signal": "gone", "above": 1}), {**rule({"signal": "power", "state": ["BATTERY"]}), "id": "ok"}])
    assert [found[0] for found in spans(made, profile, ["power"])[0]] == ["ok"]

# Asserts that a gap runs from the last reading to the first one after it, and that a state does not go on in it
@pytest.mark.fast
def test_gaps(plant):
    beat = every_minute(0, 3, 1.0) + every_minute(9, 24, 1.0)
    made = plant(beat=beat, power=every_minute(0, 2, "AC") + every_minute(2, 3, "BATTERY") + every_minute(9, 24, "AC"))
    profile = site(gaps={"signal": "beat", "minutes": 20}, rules=[rule({"signal": "power", "state": ["BATTERY"]})])
    found, answer = spans(made, profile, ["beat", "power"])
    last = (at(3) - timedelta(minutes=1)).isoformat()
    assert found == [("r", at(2).isoformat(), last), ("gap", last, at(9).isoformat())]
    assert answer["events"][1]["related"] == ["Rule"]  # the battery came before the silence

# Asserts that the time after the newest reading of all is not a gap: nothing is missing yet
@pytest.mark.fast
def test_no_gap_after_the_newest_reading(plant):
    made = plant(beat=every_minute(0, 3, 1.0))
    assert recording_gaps(made.acq.address, "urn:beat", at(0), at(24), HOUR / 2) == []

# Asserts that a signal that changes with every reading is read in parts, and that one with more changes than all the
# parts hold says since when its events are known
@pytest.mark.fast
@pytest.mark.parametrize("parts, found, incomplete", [(9, 1, []), (1, 0, [{"label": "Rule", "since": at(50 / 60).isoformat()}])])
def test_many_changes(plant, monkeypatch, parts, found, incomplete):
    monkeypatch.setattr(events, "MAX_CHANGES", 10)
    monkeypatch.setattr(events, "MAX_PARTS", parts)
    made = plant(state=every_minute(0, 0.25, "Manual") + every_minute(0.25, 1, lambda hour: f"Run | {hour}"))
    at_all, answer = spans(made, site(rules=[rule({"signal": "state", "state": ["Manual"]})]), ["state"])
    assert (len(at_all), answer["incomplete"]) == (found, incomplete)

# Asserts that an event carries the notes around it, first the ones that use the words of its rule
@pytest.mark.fast
def test_notes_about_an_event(plant, monkeypatch):
    monkeypatch.setattr(events, "read_notes", lambda site: [(at(4), "cleaned a vial"), (at(30), "the compressor failed"), (at(500), "later")])
    made = plant(air=every_minute(0, 24, lambda hour: 0.0 if 3 <= hour < 5 else 100.0))
    _, answer = spans(made, site(rules=[rule({"signal": "air", "below": 20}, words="compressor")]), ["air"])
    assert [(note["text"], note["match"]) for note in answer["events"][0]["notes"]] == [("the compressor failed", True), ("cleaned a vial", False)]
    assert [note["text"] for note in answer["notes"]] == ["cleaned a vial"]  # only those inside the window

# Asserts that the context says what each signal typically read before, during and after an event
@pytest.mark.fast
def test_event_context(plant):
    made = plant(p=every_minute(0, 10, lambda hour: 30.0 if 4 <= hour < 6 else 5.0), state=every_minute(0, 6, "Run | 0:10") + every_minute(6, 10, "Manual Control"))
    profile = site(rules=[rule({"signal": "p", "above": 20}, context=["p", "state", "gone"])])
    rows = event_context(made.acq, profile, [stream("p", unit_name="psi"), stream("state")], "r", at(4), at(6))
    assert [(row["label"], row["before"], row["during"], row["after"]) for row in rows] == [("p", 5.0, 30.0, 5.0), ("state", "Run", "Run", "Manual Control")]
