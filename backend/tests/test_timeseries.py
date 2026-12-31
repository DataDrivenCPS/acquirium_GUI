import io
import json
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError
import pyarrow as pa
import pyarrow.ipc as ipc
import pytest
import acquirium_gui.timeseries as timeseries
from acquirium_gui.timeseries import AcquiriumError, States, read_many, read_states, read_timeseries, state_name
from plant import Plant, at, every_minute

ADDRESS = "http://127.0.0.1:9999"
T0 = datetime(2026, 12, 15, 15, 55, tzinfo=timezone.utc)
T1 = T0 + timedelta(minutes=5)

def arrow_stream(rows):
    """An answer in the format of Acquirium's POST /timeseries: an Arrow stream of ts, uri, number and text."""
    columns = list(zip(*rows)) or [[], [], [], []]
    table = pa.table({
        "ts": pa.array(columns[0], type=pa.timestamp("ns", tz="UTC")),
        "uri": pa.array(columns[1], type=pa.string()),
        "number": pa.array(columns[2], type=pa.float64()),
        "text": pa.array(columns[3], type=pa.string()),
    })
    sink = io.BytesIO()
    with ipc.new_stream(sink, table.schema) as writer:
        writer.write_table(table)
    return io.BytesIO(sink.getvalue())

@pytest.fixture
def acquirium(monkeypatch):
    """Answers every request with the given rows and returns the list the requests are kept in."""
    def answer(*rows):
        requests = []
        def fake_urlopen(request, timeout):
            requests.append((request.get_method(), request.full_url, request.get_header("Accept"), json.loads(request.data)))
            return arrow_stream(rows)
        monkeypatch.setattr(timeseries, "urlopen", fake_urlopen)
        return requests
    return answer

# Asserts that each stream gets its own rows, numbers and text alike, though the rows of several can come mixed, and that one without rows is there too
@pytest.mark.fast
def test_rows_by_stream(acquirium):
    requests = acquirium((T0, "urn:a", 1.5, None), (T0, "urn:b", None, "ON"), (T1, "urn:a", None, "Bad"), (T1, "urn:a", None, None))
    assert read_many(ADDRESS, ["urn:a", "urn:b", "urn:c", "urn:a"], value_mode="typed", start=T0.isoformat()) == {
        "urn:a": [(T0, 1.5), (T1, "Bad"), (T1, None)], "urn:b": [(T0, "ON")], "urn:c": []}
    assert requests == [("POST", f"{ADDRESS}/timeseries", "application/vnd.apache.arrow.stream",
                         {"uris": ["urn:a", "urn:b", "urn:c"], "start": T0.isoformat(), "order": "asc", "value_mode": "typed"})]

# Asserts that buckets are named by their start and made of numbers only, and that changes keep the kind of value asked for
@pytest.mark.fast
@pytest.mark.parametrize("asked, body", [
    ({"every": "300s"}, {"reduce": {"kind": "resample", "every": "300s", "agg": "mean", "label": "left"}, "value_mode": "numeric"}),
    ({"every": "60s", "aggregate": "max", "value_mode": "typed"}, {"reduce": {"kind": "resample", "every": "60s", "agg": "max", "label": "left"}, "value_mode": "numeric"}),
    ({"changes_only": True, "value_mode": "text", "order": "desc", "limit": 5}, {"reduce": {"kind": "changes"}, "value_mode": "text", "order": "desc", "limit": 5}),
])
def test_what_is_asked_for(acquirium, asked, body):
    requests = acquirium((T0, "urn:a", 1.0, None))
    assert read_timeseries(ADDRESS, "urn:a", **asked) == [(T0, 1.0)]
    assert requests[0][3] == {"uris": ["urn:a"], "order": "asc", **body}

# Asserts that no stream means no request: Acquirium refuses an empty list
@pytest.mark.fast
def test_no_streams(acquirium):
    requests = acquirium()
    assert read_many(ADDRESS, []) == {} and requests == []

# Asserts that an Acquirium without the route is called too old, and that any other refusal keeps Acquirium's reason
@pytest.mark.fast
@pytest.mark.parametrize("code, body, error, reason", [
    (405, b"{}", NotImplementedError, "newer than 0.4.1"),
    (400, b'{"detail": "point has streams in different units"}', AcquiriumError, "streams in different units"),
    (503, b"not json", AcquiriumError, "503"),
])
def test_refusals(monkeypatch, code, body, error, reason):
    def refuse(request, timeout):
        raise HTTPError(request.full_url, code, "no", {}, io.BytesIO(body))
    monkeypatch.setattr(timeseries, "urlopen", refuse)
    with pytest.raises(error, match=reason):
        read_timeseries(ADDRESS, "urn:a")

@pytest.mark.fast
def test_state_name():
    assert [state_name(text) for text in ("Run | Time Remaining: 00:29:45", "Run", " OFF ")] == ["Run", "Run", "OFF"]

@pytest.fixture
def plant(monkeypatch):
    def make(**readings):
        made = Plant(readings)
        monkeypatch.setattr(timeseries, "_post", made.post)
        return made
    return make

# Asserts that a state begins at its first reading, that a detail that is new in every reading does not make a new state, and that a stream without text has none
@pytest.mark.fast
def test_states(plant):
    plant(pump=[(at(1), "OFF"), (at(2), "Run | 0:10"), (at(3), "Run | 0:05"), (at(4), "OFF"), (at(5), "OFF")], flow=every_minute(0, 5, 1.0))
    assert read_states(ADDRESS, ["urn:pump", "urn:flow"], at(0), at(24)) == {
        "urn:pump": States([(at(1), "OFF"), (at(2), "Run"), (at(4), "OFF")], at(5)), "urn:flow": None}

# Asserts that a stream that changes with every reading is read at regular steps over the whole stretch of time, and that the others still change by change.
# Fixes: only its newest changes were read, so a year of a unit with a countdown in its state had eight months missing
@pytest.mark.fast
def test_states_of_a_restless_stream(plant, monkeypatch):
    monkeypatch.setattr(timeseries, "MAX_CHANGES", 10)
    monkeypatch.setattr(timeseries, "MAX_STEPS", 24 * 12)
    made = plant(unit=every_minute(0, 1, "Manual") + every_minute(1, 24, lambda hour: f"Run | {hour}"), valve=[(at(0.501), "ON")])
    seen = read_states(ADDRESS, ["urn:unit", "urn:valve"], at(0.03), at(24))
    assert seen == {"urn:unit": States([(at(0.03), "Manual"), (at(1), "Run")], at(24) - timedelta(minutes=1)), "urn:valve": States([(at(0.501), "ON")], at(0.501))}
    assert made.requests[-1]["uris"] == ["urn:unit"] and made.requests[-1]["reduce"] == {"kind": "resample", "every": "300s", "agg": "last", "label": "left"}
    assert all(request.get("limit", 0) <= 11 for request in made.requests)
