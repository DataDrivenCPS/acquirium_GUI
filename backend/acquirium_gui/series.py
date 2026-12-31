"""Reads the history of chosen streams for the plot of the Streams page: one value per bucket of time.

Acquirium does the bucketing (GET /timeseries with `every` and `aggregate`), so a year of a stream that has a
reading every two seconds comes back as 365 daily means and not as 15 million rows.

A stream of text ("OFF", "ON", "Run") has no mean. Of its readings Acquirium sends the ones where the text changes
(`changes_only`), and from those this module works out how much of each bucket the stream spends in each state.
"""
import math
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import pyarrow.ipc as ipc

# The ranges the plot offers by name: how far back each goes from the newest reading
RANGES = {
    "day": timedelta(days=1),
    "week": timedelta(days=7),
    "month": timedelta(days=30),
    "year": timedelta(days=365),
}
# The sizes a bucket can have, in seconds, smallest first. Each divides a day evenly: _floor and the check in
# _buckets count on it.
BUCKET_SECONDS = (1, 5, 10, 30, 60, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400)
# A window is cut into at most this many buckets, about one for every three pixels of a chart, so a line has a
# point every few pixels whatever the window; only a window of more than 400 days has more, since a bucket is a
# day at most
MAX_BUCKETS = 400
# The longest window that can be asked for
MAX_WINDOW = timedelta(days=3660)
# What a bucket's value is: the mean of its readings
AGGREGATE = "mean"
# The most streams one request may ask for
MAX_SERIES = 60
# Seconds to wait for Acquirium before a request fails
REQUEST_TIMEOUT_S = 60
# How many streams are read at the same time
READERS = 6
# Bucket boundaries are counted from here (Acquirium's own starting point is a whole number of days later)
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
NO_BUCKETS = ("This Acquirium server cannot summarize readings over time, which the plot needs. "
              "It takes an Acquirium newer than 0.4.1 (GET /timeseries with `every`).")
# The most changes of state read for one stream; of more, the newest are kept. A valve that opens and closes all
# year has about 30 000.
MAX_CHANGES = 100_000
# The most states of one stream that keep their own name; of more, the ones seen least share the name OTHER
MAX_STATES = 8
OTHER = "(other)"
# The smallest step of time Acquirium keeps
TICK = timedelta(microseconds=1)
NO_CHANGES = ("This Acquirium server cannot tell where the readings of a text stream change, which the plot needs "
              "for such a stream. It takes an Acquirium newer than 0.4.1 (GET /timeseries with `changes_only`).")

class RangeError(ValueError):
    """A window that cannot be plotted: it does not end after it starts, or it is too long."""

def bucket_size(length: timedelta) -> timedelta:
    """The size of the buckets for a window of this length: the smallest that cuts it into no more than
    MAX_BUCKETS buckets, and a day for a window too long for that. A day is cut into 5 minutes, a year into days."""
    sizes = [timedelta(seconds=seconds) for seconds in BUCKET_SECONDS]
    return next((size for size in sizes if length / size <= MAX_BUCKETS), sizes[-1])

def read_timeseries(address: str, **params: Any) -> list[tuple[datetime, Any]]:
    """Acquirium's GET /timeseries for one stream, as (time, value) rows; a parameter that is None is left out.
    The Python client of Acquirium 0.4.1 cannot ask for buckets, so the route is requested directly (drivers.py
    does the same for its route). The answer is an Arrow stream, the table format Acquirium sends readings in."""
    query = urlencode({name: value for name, value in params.items() if value is not None})
    request = Request(f"{address}/timeseries?{query}", headers={"Accept": "application/vnd.apache.arrow.stream"})
    with urlopen(request, timeout=REQUEST_TIMEOUT_S) as response:
        table = ipc.open_stream(response).read_all()
    return list(zip(table.column("ts").to_pylist(), table.column("value").to_pylist()))

def stream_series(acq: Any, points: list[str], span: str = "day", window: tuple[datetime, datetime] | None = None, spread: bool = False) -> dict:
    """One entry per chosen stream: the start of each bucket of time and the mean of its readings (`times` and
    `values`) and, for its text readings, the states it goes through and the share of each bucket it spends in
    each (`states`, see _states; None for a stream with no text in the window). Every stream gets the same window, so their charts
    line up.

    The window is the range named `span` (a key of RANGES) or, when `window` is given, the time between its start
    and its end. A named range ends at the newest reading any of the streams has, not at the present moment, so
    data that stopped arriving a month ago is still in view. Either way the window starts on a bucket boundary,
    at or just before the start asked for. Raises RangeError for a window that cannot be plotted.

    A bucket with no number in it is left out, and a point Acquirium does not know (a sample stream) gets an
    empty line. With `spread` each line also has the lowest and the highest reading of each bucket (`lows` and
    `highs`), since a mean hides a spike that is shorter than a bucket."""
    if window is not None:
        start, end = (time.astimezone(timezone.utc) for time in window)
        if not start < end:
            raise RangeError("The start of the range must be before its end")
        if end - start > MAX_WINDOW:
            raise RangeError("A range can be at most 10 years long")
    uris = {point: _uri(acq, point) for point in dict.fromkeys(points)}  # dict.fromkeys drops repeats and keeps the order
    known = [uri for uri in uris.values() if uri is not None]
    with ThreadPoolExecutor(READERS) as pool:  # each read mostly waits for Acquirium, so several go side by side
        if window is None:
            newest = pool.map(lambda uri: read_timeseries(acq.address, uri=uri, limit=1, order="desc"), known)
            end = max((rows[0][0] for rows in newest if rows), default=datetime.now(timezone.utc))
            start = end - RANGES[span]
        every = bucket_size(end - start)
        start = _floor(start, every)
        # map() starts the reads at once and hands out their results as they are asked for, so the numbers and
        # the text of all the streams are under way together
        numbers = pool.map(lambda uri: _buckets(acq.address, uri, start, end, every), known)
        lows = pool.map(lambda uri: _buckets(acq.address, uri, start, end, every, "min"), known if spread else [])
        highs = pool.map(lambda uri: _buckets(acq.address, uri, start, end, every, "max"), known if spread else [])
        text = pool.map(lambda uri: _states(acq.address, uri, start, end, every), known)
        lines = dict(zip(known, numbers))
        states = dict(zip(known, text))
        extremes = {uri: (dict(low), dict(high)) for uri, low, high in zip(known, lows, highs)}

    def ends(uri: str | None) -> dict:
        if not spread:
            return {}
        low, high = extremes.get(uri, ({}, {}))
        return {"lows": [low.get(time, value) for time, value in lines.get(uri, [])],
                "highs": [high.get(time, value) for time, value in lines.get(uri, [])]}
    return {
        "start": start.isoformat(),
        "end": end.isoformat(),
        "every_seconds": int(every.total_seconds()),
        "aggregate": AGGREGATE,
        "series": [{"point": point,
                    "times": [time.isoformat() for time, _ in lines.get(uri, [])],
                    "values": [value for _, value in lines.get(uri, [])],
                    **ends(uri),
                    "states": states.get(uri)}
                   for point, uri in uris.items()],
    }

def _uri(acq: Any, point: str) -> str | None:
    """The full identifier Acquirium keeps a stream's readings under ('ns1:flow' -> 'urn:plant/flow'), or None
    for a point it cannot place: a sample stream, which has no readings."""
    try:
        return acq.client.node_uri(point)
    except ValueError:
        return None

def _floor(time: datetime, every: timedelta) -> datetime:
    """The start of the bucket `time` is in."""
    return time - (time - EPOCH) % every

def _buckets(address: str, uri: str, start: datetime, end: datetime, every: timedelta, aggregate: str = AGGREGATE) -> list[tuple[datetime, float]]:
    """The mean (or the lowest or highest reading, by `aggregate`) of each bucket of one stream between start and end, as (bucket start, mean) rows in time order,
    without the buckets that hold no number (a stream of text values has none at all)."""
    # One row more than the window has buckets. An Acquirium that does not know `every` ignores it and answers
    # with raw readings; the limit keeps that to a few hundred rows where it could be millions.
    limit = (end - start) // every + 2
    rows = read_timeseries(address, uri=uri, start=start.isoformat(), end=end.isoformat(),
                           every=f"{int(every.total_seconds())}s", aggregate=aggregate, limit=limit)
    # A bucket starts on a multiple of its size; raw readings do not all do that
    if any((time - EPOCH) % every for time, _ in rows):
        raise NotImplementedError(NO_BUCKETS)
    return [(time, value) for time, value in rows if _is_number(value)]

def state_name(text: str) -> str:
    """The state a text reading names. Some equipment adds a detail after a " | " that is different in every
    reading ("Run | Time Remaining: 00:29:45"); that is not part of the state."""
    return text.split(" | ")[0].strip()

def _states(address: str, uri: str, start: datetime, end: datetime, every: timedelta) -> dict | None:
    """The states the text readings of one stream go through between start and end, and how much of each bucket
    the stream spends in each; None for a stream with no text reading there.

    Acquirium is asked for the readings where the text changes, not for every reading. A state is taken to hold
    from its change to the next one, and the last state until the stream's newest text reading. The changes do
    not tell where a stream was silent in between, so a state is also counted across such a gap.

    `names` has the states in alphabetical order and `spans`, for each of them, runs of buckets with the share
    of their time the stream is in that state: [first, last, share], with bucket numbers counted from `start`,
    ends included, and a share from just above 0 to 1. A valve that is ON for one minute of a 5-minute bucket has
    0.2 of that bucket as ON and 0.8 as OFF. The shares are of the part of a bucket the stream has readings for,
    so in every bucket with a state they add up to 1. `newest` is the state of the newest reading and `until`
    its time. `cut` is None or, for a stream with more than MAX_CHANGES changes, the time of the oldest change
    kept: before it the states are not known."""
    window = {"uri": uri, "start": start.isoformat(), "end": end.isoformat(), "value_mode": "text", "order": "desc"}
    newest = read_timeseries(address, limit=1, **window)
    if not newest:
        return None
    until, newest_text = newest[0]
    # The newest first, and one more than is kept: that one tells whether there are more
    changes = read_timeseries(address, changes_only="true", limit=MAX_CHANGES + 1, **window)
    # No two changes in a row have the same text. An Acquirium that does not know `changes_only` ignores it and
    # answers with every reading, where most do.
    if any(text == after for (_, text), (_, after) in zip(changes, changes[1:])):
        raise NotImplementedError(NO_CHANGES)
    cut = changes[MAX_CHANGES - 1][0] if len(changes) > MAX_CHANGES else None
    changes = changes[:MAX_CHANGES][::-1]  # oldest first
    held = _folded(_seconds_held(changes, until, start, every))
    known: dict[int, float] = {}  # for each bucket, the seconds of it the stream is in any state
    for buckets in held.values():
        for bucket, seconds in buckets.items():
            known[bucket] = known.get(bucket, 0.0) + seconds
    names = sorted((name for name in held if name != OTHER), key=str.casefold) + [name for name in held if name == OTHER]
    return {
        "names": names,
        "spans": [_spans(held[name], known) for name in names],
        "newest": state_name(str(newest_text)),
        "until": until.isoformat(),
        "cut": cut.isoformat() if cut else None,
    }

def _seconds_held(changes: list[tuple[datetime, Any]], until: datetime, start: datetime, every: timedelta) -> dict[str, dict[int, float]]:
    """For each state, the seconds the stream is in it in each bucket (by bucket number, counted from `start`).
    `changes` are the readings where the text changes, oldest first; each state holds until the next change, and
    the last one until `until`."""
    size = every.total_seconds()
    moments = [(time - start).total_seconds() for time, _ in changes] + [(until - start).total_seconds()]
    held: dict[str, dict[int, float]] = {}
    for (_, text), begin, finish in zip(changes, moments, moments[1:]):
        buckets = held.setdefault(state_name(str(text)), {})
        finish = max(finish, begin + TICK.total_seconds())  # the newest reading is in its state for a moment at least
        bucket = int(begin // size)
        while begin < finish:  # bucket by bucket, from where the state begins to where it ends
            edge = min((bucket + 1) * size, finish)
            buckets[bucket] = buckets.get(bucket, 0.0) + edge - begin
            begin, bucket = edge, bucket + 1
    return held

def _folded(held: dict[str, dict[int, float]]) -> dict[str, dict[int, float]]:
    """The states with no more than MAX_STATES of them: of more, the ones the stream is in the longest are kept
    and the rest become the one state OTHER. A chart has a row for each state, and a stream of free text would
    have hundreds."""
    if len(held) <= MAX_STATES:
        return held
    kept = sorted(held, key=lambda name: sum(held[name].values()), reverse=True)[:MAX_STATES - 1]
    other: dict[int, float] = {}
    for name, buckets in held.items():
        if name not in kept:
            for bucket, seconds in buckets.items():
                other[bucket] = other.get(bucket, 0.0) + seconds
    return {**{name: held[name] for name in kept}, OTHER: other}

def _spans(buckets: dict[int, float], known: dict[int, float]) -> list[list[float]]:
    """One state's seconds in each bucket as [first, last, share] runs: the share of each bucket's known time,
    with buckets in a row that have the same share joined into one run."""
    spans: list[list[float]] = []
    for bucket in sorted(buckets):
        share = max(round(buckets[bucket] / known[bucket], 3), 0.001)  # however short, a state that is there has a share
        if spans and spans[-1][1] == bucket - 1 and spans[-1][2] == share:
            spans[-1][1] = bucket
        else:
            spans.append([bucket, bucket, share])
    return spans

def _is_number(value: Any) -> bool:
    """Whether a line can go through the value: it is not missing, not text, and not NaN or infinite (which JSON
    cannot carry either)."""
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
