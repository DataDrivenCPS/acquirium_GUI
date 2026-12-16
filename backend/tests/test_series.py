import io
import math
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit
import pyarrow as pa
import pyarrow.ipc as ipc
import pytest
import acquirium_gui.series as series
from acquirium_gui.series import MAX_BUCKETS, MAX_CHANGES, RANGES, RangeError, bucket_size, read_timeseries, stream_series

ADDRESS = "http://127.0.0.1:9999"
# The newest reading of the plant, and the bucket boundaries around it
NEWEST = datetime(2026, 12, 15, 16, 3, 14, tzinfo=timezone.utc)
T0 = datetime(2026, 12, 15, 15, 55, tzinfo=timezone.utc)
T1 = datetime(2026, 12, 15, 16, 0, tzinfo=timezone.utc)
# Where the last day before NEWEST starts, on its 5-minute boundary: bucket 0 of that window
DAY_START = datetime(2026, 12, 14, 16, 0, tzinfo=timezone.utc)

def into_day(hours, minutes=0, seconds=0):
    """A time this far into the last day; its 5-minute bucket is the number of whole 5 minutes in it."""
    return DAY_START + timedelta(hours=hours, minutes=minutes, seconds=seconds)

def node_uri(point):
    """Stands in for the Acquirium client's node_uri: expands the one prefix it knows and rejects any other."""
    prefix, name = point.split(":", 1)
    if prefix != "ns1":
        raise ValueError(f"Cannot expand '{point}'")
    return f"urn:plant/{name}"

ACQ = SimpleNamespace(address=ADDRESS, client=SimpleNamespace(node_uri=node_uri))

class FakeTimeseries:
    """Stands in for read_timeseries (Acquirium's GET /timeseries). `newest` holds the time of each stream's newest
    reading, `buckets` its bucketed rows and `texts` its text readings where the text changes (oldest first), all
    by URI. `text_newest` holds a stream's newest text reading where that is not its last change. Every request is
    kept in `calls`."""

    def __init__(self, newest, buckets, texts, text_newest):
        self.newest = newest
        self.buckets = buckets
        self.texts = texts
        self.text_newest = text_newest
        self.calls = []

    def __call__(self, address, **params):
        self.calls.append((address, params))
        uri = params["uri"]
        if params.get("value_mode") == "text":
            changes = self.texts.get(uri, [])
            if "changes_only" in params:
                return changes[::-1][:params["limit"]]  # newest first, as these requests ask
            return [self.text_newest.get(uri, changes[-1])] if changes else []
        if "every" not in params:  # the request for the newest reading
            return [(self.newest[uri], 1.0)] if uri in self.newest else []
        return self.buckets.get(uri, [])

    def bucket_calls(self):
        return [params for _, params in self.calls if "every" in params]

    def text_calls(self):
        return [params for _, params in self.calls if params.get("value_mode") == "text"]

    def newest_calls(self):
        return [params for _, params in self.calls if "every" not in params and "value_mode" not in params]

@pytest.fixture
def timeseries(monkeypatch):
    """Installs a FakeTimeseries in place of the real request and returns it."""
    def install(newest, buckets=None, texts=None, text_newest=None):
        fake = FakeTimeseries(newest, buckets or {}, texts or {}, text_newest or {})
        monkeypatch.setattr(series, "read_timeseries", fake)
        return fake
    return install

# Asserts that the window ends at the newest reading any of the streams has, and starts a range earlier on a bucket boundary
@pytest.mark.fast
def test_series_counts_back_from_the_newest_reading(timeseries):
    timeseries({"urn:plant/a": NEWEST - timedelta(days=3), "urn:plant/b": NEWEST})
    answer = stream_series(ACQ, ["ns1:a", "ns1:b"], "day")
    assert answer["end"] == "2026-12-15T16:03:14+00:00"
    assert answer["start"] == "2026-12-14T16:00:00+00:00"  # a day before, down to the 5-minute boundary
    assert (answer["every_seconds"], answer["aggregate"]) == (300, "mean")

# Asserts that each named range has its own length, cut into about 300 buckets
@pytest.mark.fast
@pytest.mark.parametrize("span, start, every_seconds", [
    ("day", "2026-12-14T16:00:00+00:00", 300),
    ("week", "2026-12-08T16:00:00+00:00", 1800),
    ("month", "2026-11-15T16:00:00+00:00", 7200),
    ("year", "2025-12-15T00:00:00+00:00", 86400),
])
def test_series_ranges(timeseries, span, start, every_seconds):
    timeseries({"urn:plant/a": NEWEST})
    answer = stream_series(ACQ, ["ns1:a"], span)
    assert (answer["start"], answer["every_seconds"]) == (start, every_seconds)
    assert 250 <= RANGES[span].total_seconds() / every_seconds <= MAX_BUCKETS

# Asserts that a window is cut into the smallest buckets that keep their number within the most a chart can show, and into days when it is too long for that
@pytest.mark.fast
@pytest.mark.parametrize("length, seconds", [
    (timedelta(minutes=5), 1),
    (timedelta(minutes=20), 5),
    (timedelta(hours=1), 10),
    (timedelta(hours=6), 60),
    (timedelta(days=1), 300),
    (timedelta(days=3), 900),
    (timedelta(days=90), 21600),
    (timedelta(days=400), 86400),
    (timedelta(days=3660), 86400),
])
def test_bucket_size(length, seconds):
    every = bucket_size(length)
    assert every == timedelta(seconds=seconds)
    assert timedelta(days=1) % every == timedelta(0)  # buckets line up with the days, which the code counts on
    assert length / every <= MAX_BUCKETS or every == timedelta(days=1)

# Asserts that a window given by its start and end is read as it is: no look for the newest reading, the start moved down to a bucket boundary, the end kept
@pytest.mark.fast
def test_series_between_a_start_and_an_end(timeseries):
    fake = timeseries({"urn:plant/a": NEWEST}, {"urn:plant/a": [(datetime(2026, 12, 1, 6, 0, tzinfo=timezone.utc), 4.5)]})
    start = datetime(2026, 12, 1, 0, 7, tzinfo=timezone.utc)
    end = datetime(2026, 12, 4, 0, 0, tzinfo=timezone.utc)
    answer = stream_series(ACQ, ["ns1:a"], window=(start, end))
    assert (answer["start"], answer["end"], answer["every_seconds"]) == ("2026-12-01T00:00:00+00:00", "2026-12-04T00:00:00+00:00", 900)
    assert answer["series"] == [{"point": "ns1:a", "times": ["2026-12-01T06:00:00+00:00"], "values": [4.5], "states": None}]
    assert fake.newest_calls() == []
    assert fake.bucket_calls() == [{
        "uri": "urn:plant/a", "start": "2026-12-01T00:00:00+00:00", "end": "2026-12-04T00:00:00+00:00",
        "every": "900s", "aggregate": "mean", "limit": 290,
    }]

# Asserts that a start and an end in another time zone are read as the moments they are
@pytest.mark.fast
def test_series_window_in_another_time_zone(timeseries):
    timeseries({})
    denver = timezone(timedelta(hours=-7))
    answer = stream_series(ACQ, ["ns1:a"], window=(datetime(2026, 12, 1, 0, 0, tzinfo=denver), datetime(2026, 12, 2, 0, 0, tzinfo=denver)))
    assert (answer["start"], answer["end"]) == ("2026-12-01T07:00:00+00:00", "2026-12-02T07:00:00+00:00")

# Asserts that a window that ends before it starts, is empty, or is longer than ten years is refused with the reason
@pytest.mark.fast
@pytest.mark.parametrize("start, end, reason", [
    (NEWEST, NEWEST - timedelta(days=1), "before"),
    (NEWEST, NEWEST, "before"),
    (NEWEST - timedelta(days=3661), NEWEST, "10 years"),
])
def test_series_refuses_a_window_that_cannot_be_plotted(timeseries, start, end, reason):
    fake = timeseries({"urn:plant/a": NEWEST})
    with pytest.raises(RangeError, match=reason):
        stream_series(ACQ, ["ns1:a"], window=(start, end))
    assert fake.calls == []

# Asserts that Acquirium is asked for the mean of each bucket of the window, and for no more rows than it has buckets
@pytest.mark.fast
def test_series_asks_acquirium_for_buckets(timeseries):
    fake = timeseries({"urn:plant/a": NEWEST})
    stream_series(ACQ, ["ns1:a"], "day")
    assert fake.calls[0] == (ADDRESS, {"uri": "urn:plant/a", "limit": 1, "order": "desc"})
    assert fake.bucket_calls() == [{
        "uri": "urn:plant/a", "start": "2026-12-14T16:00:00+00:00", "end": "2026-12-15T16:03:14+00:00",
        "every": "300s", "aggregate": "mean", "limit": 290,  # 288 whole buckets, the one the newest reading is in, and one to spare
    }]

# Asserts that each stream comes back as the times and the values of its buckets, in the order the streams were asked for
@pytest.mark.fast
def test_series_lists_the_buckets_of_each_stream(timeseries):
    timeseries({"urn:plant/a": NEWEST, "urn:plant/b": NEWEST}, {"urn:plant/a": [(T0, 1.5), (T1, 2.5)]})
    answer = stream_series(ACQ, ["ns1:b", "ns1:a", "ns1:b"], "day")
    assert answer["series"] == [
        {"point": "ns1:b", "times": [], "values": [], "states": None},  # no readings in the window; asked for twice, listed once
        {"point": "ns1:a", "times": ["2026-12-15T15:55:00+00:00", "2026-12-15T16:00:00+00:00"], "values": [1.5, 2.5], "states": None},
    ]

# Asserts that a bucket without a number (no value, text, not-a-number, infinite) is left out: a line cannot go through it and JSON cannot carry it
@pytest.mark.fast
def test_series_leaves_out_buckets_without_a_number(timeseries):
    rows = [(T0 - timedelta(minutes=15), None), (T0 - timedelta(minutes=10), math.nan), (T0 - timedelta(minutes=5), math.inf), (T0, "open"), (T1, 3)]
    timeseries({"urn:plant/a": NEWEST}, {"urn:plant/a": rows})
    [line] = stream_series(ACQ, ["ns1:a"], "day")["series"]
    assert line == {"point": "ns1:a", "times": ["2026-12-15T16:00:00+00:00"], "values": [3], "states": None}

# Asserts that a point Acquirium does not know (a sample stream) gets an empty line and no request, and that with no reading at all the window ends now
@pytest.mark.fast
def test_series_of_a_stream_acquirium_does_not_know_is_empty(timeseries):
    fake = timeseries({})
    answer = stream_series(ACQ, ["sample:ro_feed_pressure"], "day")
    assert answer["series"] == [{"point": "sample:ro_feed_pressure", "times": [], "values": [], "states": None}]
    assert fake.calls == []
    assert abs(datetime.fromisoformat(answer["end"]) - datetime.now(timezone.utc)) < timedelta(seconds=30)

# Asserts that raw readings in place of buckets (an Acquirium that ignores `every`) are refused, not plotted as if they were the whole window
@pytest.mark.fast
def test_series_refuses_an_acquirium_that_does_not_bucket(timeseries):
    timeseries({"urn:plant/a": NEWEST}, {"urn:plant/a": [(T0, 1.0), (T0 + timedelta(seconds=2), 1.1)]})
    with pytest.raises(NotImplementedError, match="newer than 0.4.1"):
        stream_series(ACQ, ["ns1:a"], "day")

# Asserts that a stream's text readings come back as its states and, for each, the share of every bucket the stream spends in it, with the buckets counted from the start of the window
@pytest.mark.fast
def test_series_lists_the_states_of_a_text_stream(timeseries):
    changes = [(into_day(0, 0, 10), "OFF"), (into_day(18, 2), "ON"), (into_day(19, 31), "OFF")]
    timeseries({"urn:plant/a": NEWEST}, texts={"urn:plant/a": changes}, text_newest={"urn:plant/a": (NEWEST, "OFF")})
    [line] = stream_series(ACQ, ["ns1:a"], "day")["series"]
    assert line["states"] == {
        "names": ["OFF", "ON"],
        # Bucket 216 is 18:00 to 18:05: OFF for its first 2 minutes (0.4 of it), ON for the other 3 (0.6).
        # Bucket 234 is 19:30 to 19:35: ON for 1 minute (0.2), OFF for 4 (0.8). Everywhere else one state has the
        # whole bucket; that includes the first and the last bucket, where the share is of the part with readings.
        "spans": [[[0, 215, 1.0], [216, 216, 0.4], [234, 234, 0.8], [235, 288, 1.0]], [[216, 216, 0.6], [217, 233, 1.0], [234, 234, 0.2]]],
        "newest": "OFF", "until": "2026-12-15T16:03:14+00:00", "cut": None,
    }
    for bucket in (216, 234):  # the shares of a bucket add up to the whole of it
        assert sum(share for spans in line["states"]["spans"] for first, last, share in spans if first <= bucket <= last) == pytest.approx(1)
    assert (line["times"], line["values"]) == ([], [])

# Asserts that Acquirium is asked for the newest text reading of each stream in the window and, only where there is one, for the readings where the text changes
@pytest.mark.fast
def test_series_asks_acquirium_for_the_changes_of_text(timeseries):
    fake = timeseries({"urn:plant/a": NEWEST, "urn:plant/b": NEWEST}, texts={"urn:plant/a": [(into_day(1), "ON")]})
    stream_series(ACQ, ["ns1:a", "ns1:b"], "day")
    window = {"start": "2026-12-14T16:00:00+00:00", "end": "2026-12-15T16:03:14+00:00", "value_mode": "text", "order": "desc"}
    calls = fake.text_calls()  # the streams are read side by side, so in no set order
    assert sorted((call["uri"], call["limit"]) for call in calls) == [("urn:plant/a", 1), ("urn:plant/a", MAX_CHANGES + 1), ("urn:plant/b", 1)]
    assert {"uri": "urn:plant/a", **window, "limit": 1} in calls
    assert {"uri": "urn:plant/a", **window, "changes_only": "true", "limit": MAX_CHANGES + 1} in calls

# Asserts that the last state holds until the stream's newest text reading and no further: a stream that went silent is not drawn on to the end of the window
@pytest.mark.fast
def test_series_states_end_at_the_newest_text_reading(timeseries):
    timeseries({"urn:plant/a": NEWEST}, texts={"urn:plant/a": [(into_day(1), "ON")]}, text_newest={"urn:plant/a": (into_day(3, 2), "ON")})
    [line] = stream_series(ACQ, ["ns1:a"], "day")["series"]
    assert line["states"]["spans"] == [[[12, 36, 1.0]]]
    assert line["states"]["until"] == "2026-12-14T19:02:00+00:00"

# Asserts that the detail after " | " is not part of the state: readings that differ only there are one state
@pytest.mark.fast
def test_series_states_leave_out_the_detail_after_the_bar(timeseries):
    changes = [(into_day(1), "Run | Time Remaining: 00:29:45"), (into_day(1, 3), "Run | Time Remaining: 00:26:45"),
               (into_day(1, 30), "Purge | Time Remaining: 00:00:15"), (into_day(1, 31), "Manual Control")]
    timeseries({"urn:plant/a": NEWEST}, texts={"urn:plant/a": changes})
    [line] = stream_series(ACQ, ["ns1:a"], "day")["series"]
    assert line["states"]["names"] == ["Manual Control", "Purge", "Run"]
    # Run from 1:00 to 1:30; then Purge has bucket 18 but for the moment of the last reading, which still counts
    assert line["states"]["spans"] == [[[18, 18, 0.001]], [[18, 18, 1.0]], [[12, 17, 1.0]]]
    assert line["states"]["newest"] == "Manual Control"

# Asserts that every reading in place of the changes (an Acquirium that ignores `changes_only`) is refused, not taken for changes
@pytest.mark.fast
def test_series_refuses_an_acquirium_that_does_not_read_changes(timeseries):
    timeseries({"urn:plant/a": NEWEST}, texts={"urn:plant/a": [(into_day(1), "ON"), (into_day(1, 3), "ON")]})
    with pytest.raises(NotImplementedError, match="changes_only"):
        stream_series(ACQ, ["ns1:a"], "day")

# Asserts that of more changes than are read the newest are kept, and the answer says from when on the states are known
@pytest.mark.fast
def test_series_keeps_the_newest_of_too_many_changes(timeseries, monkeypatch):
    monkeypatch.setattr(series, "MAX_CHANGES", 2)
    changes = [(into_day(1), "OFF"), (into_day(2), "ON"), (into_day(3), "OFF"), (into_day(4), "ON")]
    fake = timeseries({"urn:plant/a": NEWEST}, texts={"urn:plant/a": changes})
    [line] = stream_series(ACQ, ["ns1:a"], "day")["series"]
    assert line["states"]["cut"] == "2026-12-14T19:00:00+00:00"
    assert (line["states"]["names"], line["states"]["spans"]) == (["OFF", "ON"], [[[36, 47, 1.0]], [[48, 48, 1.0]]])
    assert max(call["limit"] for call in fake.text_calls()) == 3  # one more than is kept, to tell whether there are more

# Asserts that of more states than a chart has room for, the ones the stream is in the longest keep their name and the rest share one
@pytest.mark.fast
def test_series_folds_the_rarest_of_too_many_states(timeseries, monkeypatch):
    monkeypatch.setattr(series, "MAX_STATES", 3)
    changes = [(into_day(0), "A"), (into_day(8), "B"), (into_day(16), "C"), (into_day(16, 5), "D"), (into_day(16, 10), "A")]
    timeseries({"urn:plant/a": NEWEST}, texts={"urn:plant/a": changes}, text_newest={"urn:plant/a": (NEWEST, "A")})
    [line] = stream_series(ACQ, ["ns1:a"], "day")["series"]
    assert line["states"]["names"] == ["A", "B", "(other)"]
    assert line["states"]["spans"] == [[[0, 95, 1.0], [194, 288, 1.0]], [[96, 191, 1.0]], [[192, 193, 1.0]]]

def arrow_stream(times, values):
    """An answer in the format of Acquirium's GET /timeseries: an Arrow stream of ts, value and uri."""
    table = pa.table({
        "ts": pa.array(times, type=pa.timestamp("us", tz="UTC")),
        "value": pa.array(values, type=pa.float64()),
        "uri": pa.array(["urn:acquirium#1"] * len(times), type=pa.string()),
    })
    sink = io.BytesIO()
    with ipc.new_stream(sink, table.schema) as writer:
        writer.write_table(table)
    return io.BytesIO(sink.getvalue())

# Asserts that the request goes to Acquirium's /timeseries with the parameters that are set, asks for Arrow, and reads the rows out of the answer
@pytest.mark.fast
def test_read_timeseries_requests_acquirium_route(monkeypatch):
    requests = []

    def fake_urlopen(request, timeout):
        requests.append((request.full_url, request.get_header("Accept"), timeout))
        return arrow_stream([T0, T1], [1.5, None])

    monkeypatch.setattr(series, "urlopen", fake_urlopen)
    rows = read_timeseries(ADDRESS, uri="urn:plant/a", start="2026-12-14T16:00:00+00:00", end=None, every="300s", limit=290)
    assert rows == [(T0, 1.5), (T1, None)]
    [(url, accept, timeout)] = requests
    assert url.startswith(f"{ADDRESS}/timeseries?")
    # parse_qs undoes the escaping, so this also checks that the + of the time zone survived the trip
    assert parse_qs(urlsplit(url).query) == {"uri": ["urn:plant/a"], "start": ["2026-12-14T16:00:00+00:00"], "every": ["300s"], "limit": ["290"]}
    assert (accept, timeout) == ("application/vnd.apache.arrow.stream", series.REQUEST_TIMEOUT_S)

# Asserts that a stream with no readings in the window reads as no rows
@pytest.mark.fast
def test_read_timeseries_without_rows(monkeypatch):
    monkeypatch.setattr(series, "urlopen", lambda request, timeout: arrow_stream([], []))
    assert read_timeseries(ADDRESS, uri="urn:plant/a") == []
