"""Splits the readings of an analyzer that several places of the plant share into those of each place.

Such an analyzer takes turns: a valve for each place lets its water through. The control system may also keep a column
for each place, but that holds the last value, or nothing, while the analyzer is on another place. So from the time on
at which the site profile says what the valves mean, the column of a place is replaced by what the analyzer read while
the valve of that place was open. The other times are empty: nothing was measured there."""
from datetime import datetime, timedelta, timezone
from typing import Any
from .events import state_spans
from .site import Multiplexer, Signals, Site
from .timeseries import read_many, read_states

Rows = list[tuple[datetime, Any]]

# The analyzer is read in steps no longer than these many seconds, of which at most so many, so that few of them have
# water of two places
STEP_SECONDS = (60, 300, 600, 900, 1800, 3600)
MAX_STEPS = 12_000

def sharing(site: Site, signals: Signals, stream: dict) -> Multiplexer | None:
    """The analyzer that measures what this stream should say; None for a stream with a sensor of its own."""
    if stream.get("lab") or stream.get("number") is not None:
        return None
    return next((one for one in site.multiplexers if one.parameter == stream.get("parameter") and stream.get("location") in one.valves.values()
                 and one.signal not in stream.get("aliases", []) and signals.uri(one.signal)), None)

def began(multiplexer: Multiplexer) -> datetime:
    """From when on the valves mean what the profile says. The profile writes it as the control system stores its times."""
    return datetime.fromisoformat(multiplexer.since).replace(tzinfo=timezone.utc)

def open_valves(address: str, signals: Signals, multiplexer: Multiplexer, start: datetime, end: datetime) -> dict[str, list[tuple[datetime, datetime]]]:
    """When the analyzer was on each of its places between start and end: while a valve of that place was ON."""
    places: dict[str, list[tuple[datetime, datetime]]] = {location: [] for location in multiplexer.valves.values()}
    start = max(start, began(multiplexer))
    valves = {signals.uri(valve): location for valve, location in multiplexer.valves.items() if signals.uri(valve)}
    if start < end:
        for uri, seen in read_states(address, list(valves), start, end).items():
            places[valves[uri]] += state_spans(seen, ["ON"])
    return {location: sorted(spans) for location, spans in places.items()}

def measured(multiplexer: Multiplexer, spans: list[tuple[datetime, datetime]]) -> list[tuple[datetime, datetime]]:
    """The spans without their first minutes, in which the line still holds water of the place before."""
    flushed = timedelta(minutes=multiplexer.flush_minutes)
    return [(start + flushed, end) for start, end in spans if end - start > flushed]

def read_shared(address: str, signals: Signals, multiplexer: Multiplexer, start: datetime, end: datetime, every: timedelta | None = None) -> dict[str, dict[str, Rows]]:
    """What the analyzer read of each place between start and end: {place: {"mean": rows, "min": rows, "max": rows}},
    in buckets of `every`, or {place: {"mean": rows}} with each reading. A mean is that of all the readings of its
    bucket that are of the place, and not of the means of smaller steps."""
    turns = {place: measured(multiplexer, spans) for place, spans in open_valves(address, signals, multiplexer, start, end).items()}
    first = max(start, began(multiplexer))
    uri = signals.uri(multiplexer.signal)
    if first >= end:
        return {place: {"mean": [], "min": [], "max": []} for place in turns}
    window = {"start": first.isoformat(), "end": end.isoformat()}
    if every is None:
        rows = read_many(address, [uri], value_mode="numeric", **window)[uri]
        return {place: {"mean": _within(rows, spans, timedelta(0))} for place, spans in turns.items()}
    step = _step(end - first, every)
    read = {aggregate: read_many(address, [uri], every=f"{int(step.total_seconds())}s", aggregate=aggregate, **window)[uri]
            for aggregate in ("sum", "count", "min", "max")}
    return {place: _bucketed({aggregate: dict(_within(rows, spans, step)) for aggregate, rows in read.items()}, every) for place, spans in turns.items()}

def shared_columns(acq: Any, site: Site, catalog: list[dict], points: list[str], start: datetime, end: datetime,
                   every: timedelta | None = None) -> dict[str, tuple[datetime, dict, dict[str, Rows]]]:
    """For those of the points that a shared analyzer measures: from when on, the analyzer's stream, and what it read
    of that place (see read_shared)."""
    signals = Signals(acq, site, catalog) if site.multiplexers else None
    wanted = {stream["point"]: (stream, one) for stream in catalog if signals and stream["point"] in points and (one := sharing(site, signals, stream))}
    found = {}
    for multiplexer in site.multiplexers:
        places = {point: stream["location"] for point, (stream, one) in wanted.items() if one is multiplexer}
        if places and began(multiplexer) < end:
            read = read_shared(acq.address, signals, multiplexer, start, end, every)
            found |= {point: (began(multiplexer), signals.get(multiplexer.signal), read[place]) for point, place in places.items()}
    return found

def with_shared(acq: Any, site: Site, catalog: list[dict], answer: dict) -> dict:
    """What stream_series answers, with the line of each place that a shared analyzer measures replaced by what it read
    there. `shared` of such a line names the analyzer and says from when on; it is None for any other line."""
    start, end, every = datetime.fromisoformat(answer["start"]), datetime.fromisoformat(answer["end"]), timedelta(seconds=answer["every_seconds"])
    columns = shared_columns(acq, site, catalog, [line["point"] for line in answer["series"]], start, end, every)
    for line in answer["series"]:
        line["shared"] = None
        if line["point"] in columns:
            since, analyzer, rows = columns[line["point"]]
            # what the column of the place itself said before the valves meant what they do now
            kept = [index for index, time in enumerate(line["times"]) if datetime.fromisoformat(time) + every <= since]
            line["times"] = [line["times"][index] for index in kept] + [time.isoformat() for time, _ in rows["mean"]]
            for key, aggregate in (("values", "mean"), ("lows", "min"), ("highs", "max")):
                if key in line:
                    line[key] = [line[key][index] for index in kept] + [value for _, value in rows[aggregate]]
            line["shared"] = {"label": analyzer["label"], "since": since.isoformat()}
    return answer

def _step(length: timedelta, every: timedelta) -> timedelta:
    """The size of the steps: small, but not too many of them, and a whole number of them in a bucket."""
    for seconds in STEP_SECONDS:
        step = timedelta(seconds=seconds)
        if step >= every:
            return every
        if length / step <= MAX_STEPS and every % step == timedelta(0):
            return step
    return every

def _within(rows: Rows, spans: list[tuple[datetime, datetime]], step: timedelta) -> Rows:
    """The rows whose whole step lies in one of the spans, both in order of time."""
    found, index = [], 0
    for time, value in rows:
        while index < len(spans) and (spans[index][1] < time + step or spans[index][1] <= time):  # a span does not have its end
            index += 1
        if index == len(spans):
            break
        if spans[index][0] <= time and value is not None:
            found.append((time, value))
    return found

def _bucketed(steps: dict[str, dict[datetime, float]], every: timedelta) -> dict[str, Rows]:
    """The steps of one place as buckets."""
    epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
    buckets: dict[datetime, list[datetime]] = {}
    for time in steps["sum"]:
        buckets.setdefault(time - (time - epoch) % every, []).append(time)
    return {
        "mean": [(bucket, sum(steps["sum"][time] for time in times) / sum(steps["count"][time] for time in times)) for bucket, times in buckets.items()],
        "min": [(bucket, min(steps["min"][time] for time in times)) for bucket, times in buckets.items()],
        "max": [(bucket, max(steps["max"][time] for time in times)) for bucket, times in buckets.items()],
    }
