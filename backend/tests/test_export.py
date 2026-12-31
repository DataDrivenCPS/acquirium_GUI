import csv
import io
from datetime import timedelta
import pytest
import acquirium_gui.export as export
import acquirium_gui.timeseries as timeseries
from acquirium_gui.export import csv_rows, heading, raw_chunk
from plant import Plant, at, every_minute, site, stream

def table(monkeypatch, readings, streams, hours, every=None, zone=None, profile=None, catalog=None):
    plant = Plant(readings)
    monkeypatch.setattr(timeseries, "_post", plant.post)
    return list(csv.reader(io.StringIO("".join(csv_rows(plant.acq, profile or site(timezone=zone), catalog or streams, streams, at(0), at(hours), every)))))

@pytest.mark.fast
def test_heading():
    assert heading(stream("INF-TOC (ppm)", label="Influent TOC", unit_name="ppm")) == "Influent TOC (ppm) [INF-TOC (ppm)]"
    assert heading(stream("x", label="CPU", signal=None, unit="unit:PERCENT")) == "CPU (PERCENT)"

# Asserts that every reading has a row at its own time, numbers and text alike, with an empty cell where a stream has none
@pytest.mark.fast
def test_every_reading(monkeypatch):
    rows = table(monkeypatch, {"a": [(at(0), 1.5), (at(1), 2.5)], "b": [(at(1), "<0.20"), (at(2), "Run")]}, [stream("a"), stream("b")], 3)
    assert rows == [["Time (UTC)", "a [a]", "b [b]"], ["2026-09-01 00:00:00", "1.5", ""], ["2026-09-01 01:00:00", "2.5", "<0.20"], ["2026-09-01 02:00:00", "", "Run"]]

# Asserts that a long export, which is read in pieces, has every reading once and in order
@pytest.mark.fast
def test_pieces_fit_together(monkeypatch):
    monkeypatch.setattr(export, "raw_chunk", lambda count: timedelta(hours=1))
    rows = table(monkeypatch, {"a": every_minute(0, 5, 1.0)}, [stream("a")], 5)[1:]
    assert len(rows) == 300 == len({row[0] for row in rows}) and rows == sorted(rows)

# Asserts that means have a row for each bucket, beside the state the plant was in then, without its countdown
@pytest.mark.fast
def test_means(monkeypatch):
    rows = table(monkeypatch, {"a": every_minute(0, 3, lambda hour: float(int(hour + 0.001))), "b": [(at(0), "Run | 0:10"), (at(2.5), "Manual")]}, [stream("a"), stream("b")], 3, every=3600)
    assert [row[1:] for row in rows[1:]] == [["0.0", "Run"], ["1.0", "Run"], ["2.0", "Manual"]]

# Asserts that times are written on the plant's clock
@pytest.mark.fast
def test_zone(monkeypatch):
    rows = table(monkeypatch, {"a": [(at(12), 1.0)]}, [stream("a")], 24, zone="America/Denver")
    assert rows[0][0] == "Time (America/Denver)" and rows[1][0] == "2026-09-01 06:00:00"

@pytest.mark.fast
def test_raw_chunk_shrinks_with_more_streams():
    assert [raw_chunk(count).days for count in (1, 6, 60)] == [30, 15, 1]

# Asserts that the column of a place that a shared analyzer measures has what the analyzer read there, as in the plot, and says so in its heading
@pytest.mark.fast
def test_a_shared_analyzer(monkeypatch):
    readings = {"baf": every_minute(0, 4, 0.0), "shared": every_minute(0, 4, lambda hour: 8.0 if hour < 2 else 6.0), "v1": every_minute(0, 2, "ON") + every_minute(2, 4, "OFF"), "v2": every_minute(0, 2, "OFF") + every_minute(2, 4, "ON")}
    profile = site(multiplexers=[{"signal": "shared", "parameter": "toc", "since": "2026-09-01T00:00", "valves": {"v1": "influent", "v2": "baf"}}])
    baf = stream("baf", location="baf", parameter="toc")
    rows = table(monkeypatch, readings, [baf], 4, every=3600, profile=profile, catalog=[baf, stream("shared"), stream("v1"), stream("v2")])
    assert rows == [["Time (UTC)", "baf [baf; shared from 2026-09-01]"], ["2026-09-01 02:00:00", "6.0"], ["2026-09-01 03:00:00", "6.0"]]
