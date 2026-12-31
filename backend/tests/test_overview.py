from datetime import timedelta
import pytest
import acquirium_gui.timeseries as timeseries
from acquirium_gui.overview import newest_moment, plant_overview
from plant import Plant, at, every_minute, site, stream

PROFILE = site(overview=[{"label": "Filter", "states": ["filter", "gone"], "values": ["flow", "ph"]}, {"label": "Power", "states": ["power", "pump", "unit"]}],
               rules=[{"id": "low", "label": "Flow low", "conditions": [{"signal": "flow", "below": 1}]}], gaps={"signal": "beat", "minutes": 1_000_000})
STREAMS = [stream("filter"), stream("flow", label="Filter flow", unit_name="GPM"), stream("ph"), stream("power"), stream("pump"), stream("unit"), stream("beat")]
DAY = 24

@pytest.fixture
def show(monkeypatch):
    """Shows a plant as it was at some hour. It ran until hour 95 and then stopped: its flow is 0 from then on."""
    plant = Plant({"filter": every_minute(0, 95, "Run | 0:10") + every_minute(95, 100, "Off"), "power": every_minute(0, 100, "AC"),
                   "pump": every_minute(0, 20, "ON") + every_minute(20, 100, "OFF"), "unit": every_minute(0, 100, lambda hour: f"Run | {hour}"),
                   "flow": every_minute(0, 95, lambda hour: 5.0 + hour % 2) + every_minute(95, 100, 0.0), "ph": every_minute(0, 60, 7.0),
                   "beat": every_minute(0, 100, 1.0)})
    monkeypatch.setattr(timeseries, "_post", plant.post)
    def look(moment=None):
        now = newest_moment(plant.acq, PROFILE, STREAMS, moment)
        return now and plant_overview(plant.acq, PROFILE, STREAMS, now)
    return look

def states(part):
    return {state["label"]: (state["state"], state["since"], state["longer"]) for state in part["states"]}

# Asserts that the plant is shown at its newest reading: each state with the time it began, each value with the day before it, and the alarm that is on
@pytest.mark.fast
def test_the_plant_now(show):
    found = show()
    assert found["at"] == (at(100) - timedelta(minutes=1)).isoformat()
    filter_, power = found["parts"]
    assert [part["label"] for part in found["parts"]] == ["Filter", "Power"]
    assert filter_["states"] == [{"point": "urn:filter", "label": "filter", "unit": None, "state": "Off", "since": at(95).isoformat(), "longer": False}]
    flow, ph = filter_["values"]
    assert (flow["label"], flow["unit"], flow["value"], flow["late"], flow["still"]) == ("Filter flow", "GPM", 0.0, False, False)
    assert len(flow["curve"]) in (48, 49) and flow["curve"][-1] == [at(99.5).isoformat(), 0.0]
    assert (ph["value"], ph["time"], ph["late"]) == (7.0, (at(60) - timedelta(minutes=1)).isoformat(), True)  # its readings stopped
    assert [(event["label"], event["start"], event["on"]) for event in found["events"]] == [("Flow low", at(95).isoformat(), True)]

# Asserts that a state that did not change for days has the time it began too, that one that was there from the first reading can be older, and that a countdown in the text is not a change
@pytest.mark.fast
def test_states_that_last(show):
    found = states(show()["parts"][1])
    assert found["pump"] == ("OFF", at(20).isoformat(), False)
    assert found["power"][0] == "AC" and found["power"][1] == at(0).isoformat()
    assert found["unit"] == ("Run", (at(100) - timedelta(minutes=1, days=2)).isoformat(), True)

# Asserts that a moment in the past is shown as it was then, with nothing of what came later
@pytest.mark.fast
def test_the_plant_as_it_was(show):
    found = show(at(12))
    assert found["at"] == at(12).isoformat()
    assert (states(found["parts"][0])["filter"][0], states(found["parts"][1])["pump"][0]) == ("Run", "ON")
    assert (found["parts"][0]["values"][1]["late"], found["parts"][0]["values"][1]["still"], found["events"]) == (False, True, [])

@pytest.mark.fast
def test_before_the_first_reading(show):
    assert show(at(-1)) is None
