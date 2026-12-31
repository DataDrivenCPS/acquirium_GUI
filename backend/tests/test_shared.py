from datetime import timedelta
import pytest
import acquirium_gui.timeseries as timeseries
from acquirium_gui.series import stream_series
from acquirium_gui.shared import read_shared, sharing, with_shared
from acquirium_gui.site import Signals
from plant import Plant, at, every_minute, site, stream

PROFILE = site(multiplexers=[{"signal": "shared", "parameter": "toc", "since": "2026-09-01T04:00", "flush_minutes": 10, "valves": {"v1": "influent", "v2": "baf"}}])
INFLUENT, BAF = stream("inf", location="influent", parameter="toc"), stream("baf", location="baf", parameter="toc")
CATALOG = [INFLUENT, BAF, stream("shared", label="TOC analyzer", location="analyzer", parameter="toc"), stream("v1"), stream("v2"),
           stream("lab", location="baf", parameter="toc", lab=True), stream("baf-2", location="baf", parameter="toc", number=2)]

@pytest.fixture
def plant(monkeypatch):
    """The analyzer is on the influent until 12:00 and on the BAF after that, with a different value every minute. The
    columns of the places hold 1 for the influent and 0 for the BAF all day."""
    made = Plant({"shared": every_minute(0, 24, lambda hour: 8.0 + hour if hour < 12 else 6.0), "inf": every_minute(0, 24, 1.0), "baf": every_minute(0, 24, 0.0),
                  "v1": every_minute(0, 12, "ON") + every_minute(12, 24, "OFF"), "v2": every_minute(0, 12, "OFF") + every_minute(12, 24, "ON")})
    monkeypatch.setattr(timeseries, "_post", made.post)
    return made

# Asserts that only the column of a place on the analyzer's list is replaced: not the analyzer, a lab stream, or a unit of its own
@pytest.mark.fast
def test_who_shares(plant):
    signals = Signals(plant.acq, PROFILE, CATALOG)
    assert [one["label"] for one in CATALOG if sharing(PROFILE, signals, one)] == ["inf", "baf"]

# Asserts that each place gets the readings from while its valve was open, without the first minutes after a switch, and none from before the valves meant this
@pytest.mark.fast
def test_every_reading_of_a_place(plant):
    signals = Signals(plant.acq, PROFILE, CATALOG)
    read = read_shared(plant.acq.address, signals, PROFILE.multiplexers[0], at(0), at(24))
    influent, baf = read["influent"]["mean"], read["baf"]["mean"]
    assert (influent[0][0], influent[-1][0]) == (at(4) + timedelta(minutes=10), at(12) - timedelta(minutes=1))
    assert (baf[0], baf[-1][0]) == ((at(12) + timedelta(minutes=10), 6.0), at(24) - timedelta(minutes=2))  # up to the newest reading of the valve

# Asserts that the mean of a bucket is that of all its readings of the place, though it is read in smaller steps
@pytest.mark.fast
def test_the_mean_is_of_the_readings(plant):
    signals = Signals(plant.acq, PROFILE, CATALOG)
    read = read_shared(plant.acq.address, signals, PROFILE.multiplexers[0], at(0), at(24), every=timedelta(hours=3))
    readings = [8.0 + minute / 60 for minute in range(4 * 60 + 10, 6 * 60)]  # 4:10 to 6:00, in the bucket of 3:00
    first, mean = read["influent"]["mean"][0]
    assert (first, mean) == (at(3), pytest.approx(sum(readings) / len(readings)))
    assert (read["influent"]["min"][0][1], read["influent"]["max"][0][1]) == (pytest.approx(readings[0]), pytest.approx(readings[-1]))
    assert [time for time, _ in read["baf"]["mean"]] == [at(12), at(15), at(18), at(21)]

# Asserts that in the plot the line of a place is its own column before the valves meant this, and what the analyzer read there after
@pytest.mark.fast
def test_in_the_plot(plant):
    points = ["urn:baf", "urn:inf", "urn:shared"]
    answer = with_shared(plant.acq, PROFILE, CATALOG, stream_series(plant.acq, points, window=(at(0), at(24)), spread=True))
    baf, influent, analyzer = answer["series"]
    values = dict(zip(baf["times"], baf["values"]))
    assert (values[at(3).isoformat()], values[at(13).isoformat()]) == (0.0, 6.0)
    assert not any(at(4).isoformat() <= time < at(12.1).isoformat() for time in values)
    assert baf["shared"] == {"label": "TOC analyzer", "since": at(4).isoformat()}
    assert len(baf["values"]) == len(baf["lows"]) == len(baf["highs"]) == len(baf["times"])
    assert max(influent["times"]) < at(12).isoformat() and influent["values"][-1] > 19
    assert analyzer["shared"] is None and len(analyzer["values"]) == 288

# Asserts that a stretch of time from before the valves meant this is left as it is
@pytest.mark.fast
def test_before_that_time(plant):
    answer = with_shared(plant.acq, PROFILE, CATALOG, stream_series(plant.acq, ["urn:baf"], window=(at(0), at(3)), spread=True))
    assert answer["series"][0]["shared"] is None and set(answer["series"][0]["values"]) == {0.0}
