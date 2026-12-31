from datetime import timedelta
import pytest
import acquirium_gui.timeseries as timeseries
from acquirium_gui.runs import filter_runs
from plant import Plant, at, every_minute, site, stream

FILTERS = {"backwash": ["Drop", "Wash"], "washed": ["Wash"], "run": ["Run"], "min_flow": 0.5,
           "units": [{"label": "Filter 1", "state": "state", "flow": "flow", "valve": "valve"}]}
STREAMS = [stream("state"), stream("flow", unit_name="GPM"), stream("valve", unit_name="%"),
           stream("in", unit_name="mg/L", location="influent", parameter="toc"), stream("out", unit_name="mg/L", location="filter", parameter="toc"),
           stream("in-lab", location="influent", parameter="toc", lab=True)]
# Washed at hour 10 and at hour 40, with 12 hours of standby in between; the valve opens further from hour 30 on
STATES = [(at(0), "Run"), (at(10), "Drop"), (at(10.1), "Wash"), (at(10.5), "Run"), (at(15), "Standby"), (at(27), "Run"), (at(40), "Drop"), (at(40.1), "Wash"), (at(40.5), "Run"), (at(50), "Run")]
def flowing(hour):
    return 0.1 if 15 <= hour < 27 else 2.0
def opening(hour):
    return 0.0 if 15 <= hour < 27 else 50.0 if hour < 30 else 80.0

def runs(monkeypatch, start=0, end=50, filters=FILTERS, **readings):
    plant = Plant({"state": STATES, "flow": every_minute(0, 50, flowing), "valve": every_minute(0, 50, opening), **readings})
    monkeypatch.setattr(timeseries, "_post", plant.post)
    return filter_runs(plant.acq, site(filters=filters), STREAMS, at(start), at(end))

# Asserts that a run goes from one backwash to the next, that standby counts neither as hours nor as water, and that
# the runs before the first and after the last backwash say that they are not whole
@pytest.mark.fast
def test_runs_between_backwashes(monkeypatch):
    answer = runs(monkeypatch)
    first, middle, last = answer["units"][0]["runs"]
    assert (middle["start"], middle["end"]) == (at(10.5).isoformat(), at(40).isoformat())
    assert middle["hours"] == 17.5  # 10:30 to 15:00 and 27:00 to 40:00
    assert middle["volume"] == pytest.approx(17.5 * 60 * 2) and answer["volume_unit"] == "gal"
    assert [run["whole"] for run in (first, middle, last)] == [[False, True], [True, True], [True, False]]
    assert middle["also"] == [{"state": "Standby", "hours": 12.0}] and first["also"] == []
    assert answer["units"][0]["points"] == ["urn:state", "urn:flow", "urn:valve"]

# Asserts that a valve that has to open further for the same flow is lost permeability: 50 % open to 80 % open
@pytest.mark.fast
def test_permeability(monkeypatch):
    middle = runs(monkeypatch)["units"][0]["runs"][1]
    assert (middle["flows"], middle["valves"]) == ([2.0, 2.0], [50.0, 80.0])
    assert middle["change_percent"] == pytest.approx((50 / 80 - 1) * 100)
    hours, flows, valves = zip(*middle["curve"])
    assert flows[0] == 2.0 and valves[0] == 50.0 and valves[-1] == 80.0
    assert hours[0] == 0.5 and not any(5 < hour < 16 for hour in hours)  # nothing while in standby

# Asserts that no permeability is given where the numbers do not tell it: more flow through a valve that is open further,
# a run of a few hours, and a filter without a valve
@pytest.mark.fast
def test_permeability_that_is_not_known(monkeypatch):
    more = runs(monkeypatch, flow=every_minute(0, 50, lambda hour: 0.1 if 15 <= hour < 27 else 1.0 if hour < 30 else 2.0))
    assert more["units"][0]["runs"][1]["change_percent"] is None
    short = runs(monkeypatch, state=[(at(0), "Run"), (at(10), "Wash"), (at(10.5), "Run"), (at(14), "Wash"), (at(14.5), "Run"), (at(50), "Run")])
    assert short["units"][0]["runs"][1]["change_percent"] is None
    bare = runs(monkeypatch, filters={**FILTERS, "units": [{"label": "Filter 1", "state": "state", "flow": "flow"}]})
    assert bare["units"][0]["runs"][1]["change_percent"] is None and bare["units"][0]["points"] == ["urn:state", "urn:flow"]

# Asserts that a backwash that was broken off before the water went through ends no run
@pytest.mark.fast
def test_a_backwash_that_was_broken_off(monkeypatch):
    states = [(at(0), "Run"), (at(10), "Wash"), (at(10.5), "Run"), (at(20), "Drop"), (at(20.1), "Run"), (at(40), "Wash"), (at(40.5), "Run"), (at(50), "Run")]
    middle = runs(monkeypatch, state=states)["units"][0]["runs"][1]
    assert (middle["start"], middle["end"]) == (at(10.5).isoformat(), at(40).isoformat())

# Asserts that a run that reaches into the window is given whole, and one outside of it not at all
@pytest.mark.fast
def test_runs_at_the_edge_of_the_window(monkeypatch):
    found = runs(monkeypatch, start=30, end=35)["units"][0]["runs"]
    assert [(run["start"], run["end"]) for run in found] == [(at(10.5).isoformat(), at(40).isoformat())]

# Asserts that what goes in and out is the mean over the run, by lab and by sensor; that the load is worked out from the
# lab where it has a result; and that a sensor that never moves counts as not measuring
@pytest.mark.fast
def test_water_during_a_run(monkeypatch):
    filters = {**FILTERS, "water": [{"label": "TOC", "before": "in", "after": "out"}]}
    readings = {"in": every_minute(0, 50, lambda hour: 8.0 if int(hour) % 2 else 9.0), "out": every_minute(0, 50, 5.0), "in-lab": [(at(12), 10.0), (at(45), "<0.5")]}
    _, middle, last = runs(monkeypatch, filters=filters, **readings)["units"][0]["runs"]
    [toc] = middle["water"]
    assert toc["lab"] == [10.0, None]
    assert toc["sensor"][0] == pytest.approx(8.5, abs=0.05) and toc["sensor"][1] is None
    assert toc["grams"] == pytest.approx(middle["volume"] * 3.785 * 10 / 1000)
    assert last["water"][0]["lab"] == [None, None]  # under the detection limit
    assert last["water"][0]["grams"] == pytest.approx(last["volume"] * 3.785 * last["water"][0]["sensor"][0] / 1000)

# Asserts that a flow in a unit that is not known gives no volume, and a filter whose signals are missing is left out
@pytest.mark.fast
def test_unknown_unit_and_missing_filter(monkeypatch):
    plant = Plant({"state": STATES, "flow": every_minute(0, 50, flowing), "valve": every_minute(0, 50, opening)})
    monkeypatch.setattr(timeseries, "_post", plant.post)
    units = [*FILTERS["units"], {"label": "Filter 2", "state": "nowhere", "flow": "nowhere"}]
    answer = filter_runs(plant.acq, site(filters={**FILTERS, "units": units}), [STREAMS[0], stream("flow", unit_name="buckets"), STREAMS[2]], at(0), at(50))
    assert answer["volume_unit"] is None and answer["units"][0]["runs"][1]["volume"] is None
    assert [unit["label"] for unit in answer["units"]] == ["Filter 1"]
