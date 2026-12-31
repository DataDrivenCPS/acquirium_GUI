"""Writes the readings of chosen streams as CSV, piece by piece, so a long stretch of time needs little memory."""
import csv
import io
from collections.abc import Iterator
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo
from .timeseries import States, read_many, read_states

# How much is read at once: so many days of all the streams together. Acquirium takes about as long for a day of raw
# readings as for a week, so small pieces would be slow; large ones of many streams would need much memory.
RAW_STREAM_DAYS = 90
MEAN_CHUNK = timedelta(days=30)

def raw_chunk(streams: int) -> timedelta:
    return timedelta(days=min(max(RAW_STREAM_DAYS // streams, 1), 30))

def heading(stream: dict) -> str:
    """'Influent TOC (ppm)', and the control system's own name behind it where it has one: [INF-TOC (ppm)]"""
    unit = stream.get("unit_name") or (stream.get("unit") or "").split(":")[-1]
    name = f"{stream['label'] or stream['point']}{f' ({unit})' if unit and unit != 'UNITLESS' else ''}"
    return f"{name} [{stream['signal']}]" if stream.get("signal") else name

def csv_rows(acq: Any, streams: list[dict], start: datetime, end: datetime, every: int | None, zone: str | None) -> Iterator[str]:
    """The lines of the file: a time and a column for each stream. With `every` (seconds) a row is the mean of that
    long, else there is a row for each time any of the streams has a reading. Text (a state, or a lab result under
    the detection limit) is written as it is. With `every` a row has the state the stream was in or, where it changed,
    the first one it changed to, without a detail that is new in every reading (see state_name)."""
    uris = [acq.client.node_uri(stream["point"]) for stream in streams]
    clock = ZoneInfo(zone or "UTC")
    line = io.StringIO()
    writer = csv.writer(line)

    def flush() -> str:
        text = line.getvalue()
        line.seek(0)
        line.truncate()
        return text

    writer.writerow([f"Time ({zone or 'UTC'})", *(heading(stream) for stream in streams)])
    yield flush()
    chunk = raw_chunk(len(streams)) if every is None else MEAN_CHUNK
    at = start
    while at < end:
        until = min(at + chunk, end)
        columns = _columns(acq.address, uris, at, until, every)
        held = [""] * len(columns)  # with `every`, the state each stream of text is in
        # a reading on the edge of two pieces belongs to the second one
        for time in sorted(time for time in set().union(*(values for values, _ in columns)) if time < until):
            row = [time.astimezone(clock).strftime("%Y-%m-%d %H:%M:%S")]
            for index, (values, states) in enumerate(columns):
                if states:
                    held[index] = values.get(time, held[index])
                row.append(held[index] if states else values.get(time, ""))
            writer.writerow(row)
            if line.tell() > 100_000:
                yield flush()
        yield flush()
        at = until

def _columns(address: str, uris: list[str], start: datetime, end: datetime, every: int | None) -> list[tuple[dict[datetime, Any], bool]]:
    """What each stream has between start and end, by time, and whether that is a state that holds until the next."""
    window = {"start": start.isoformat(), "end": end.isoformat()}
    if every is None:
        rows = read_many(address, uris, value_mode="typed", **window)
        return [({time: value for time, value in rows[uri] if value is not None}, False) for uri in uris]
    means = {uri: {time: value for time, value in rows if value is not None}
             for uri, rows in read_many(address, uris, every=f"{every}s", **window).items()}
    states = read_states(address, [uri for uri in uris if not means[uri]], start, end)
    return [(means[uri], False) if means[uri] else (_starts(states[uri], every), True) for uri in uris]

def _starts(seen: States | None, every: int) -> dict[datetime, Any]:
    """The first state that begins in each bucket in which one does, by the start of the bucket."""
    found: dict[datetime, Any] = {}
    for time, name in seen.changes if seen else []:
        found.setdefault(datetime.fromtimestamp(time.timestamp() // every * every, time.tzinfo), name)
    return found
