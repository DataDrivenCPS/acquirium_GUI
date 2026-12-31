"""Finds what happened in a stretch of time: when an alarm rule of the site profile was on, when nothing was recorded,
and what the operators wrote about it.

Acquirium stores readings, not alarms, so an event is worked out from the readings each time it is asked for. A rule
is a list of conditions; each gives the stretches of time (spans) in which it holds, and the rule is on where the spans
of all its conditions overlap."""
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any
from .notes import read_notes, reason_at, shutdown_reasons
from .series import READERS
from .site import Condition, Rule, Signals, Site
from .timeseries import States, read_many, read_states, read_timeseries

Span = tuple[datetime, datetime]

# The buckets a numeric condition is checked in, by how long the window is: (up to this long, seconds)
CHECK_SECONDS = ((timedelta(days=7), 60), (timedelta(days=62), 300), (timedelta(days=400), 1800))
# The most events of one rule that are sent; of more, the newest
MAX_EVENTS = 200
# The notes an event is shown with: from this long before it starts until this long after it ends, and at most so many
NOTES_BEFORE, NOTES_AFTER, MAX_NOTES = timedelta(hours=12), timedelta(hours=36), 6
# Another event is named with one when it was on at most this long before that one started
RELATED = timedelta(hours=1)
# How long before and after an event its context signals are read
AROUND = timedelta(minutes=30)

# ---------- spans ----------

def overlap(first: list[Span], second: list[Span]) -> list[Span]:
    """The stretches of time that are in both lists (each in order, its spans apart)."""
    both, i, j = [], 0, 0
    while i < len(first) and j < len(second):
        start, end = max(first[i][0], second[j][0]), min(first[i][1], second[j][1])
        if start < end:
            both.append((start, end))
        if first[i][1] < second[j][1]:
            i += 1
        else:
            j += 1
    return both

def without(spans: list[Span], holes: list[Span]) -> list[Span]:
    """The spans with the holes cut out of them."""
    left = []
    for start, end in spans:
        for hole_start, hole_end in holes:
            if hole_end <= start or hole_start >= end:
                continue
            if hole_start > start:
                left.append((start, hole_start))
            start = max(start, hole_end)
            if start >= end:
                break
        if start < end:
            left.append((start, end))
    return left

def merged(spans: list[Span], within: timedelta) -> list[Span]:
    """The spans with two that are no further apart than `within` made one."""
    joined: list[Span] = []
    for start, end in spans:
        if joined and start - joined[-1][1] <= within:
            joined[-1] = (joined[-1][0], max(end, joined[-1][1]))
        else:
            joined.append((start, end))
    return joined

# ---------- readings -> spans ----------

def check_step(length: timedelta) -> timedelta:
    return timedelta(seconds=next((seconds for limit, seconds in CHECK_SECONDS if length <= limit), 10800))

def state_spans(seen: States | None, states: list[str]) -> list[Span]:
    """When a stream of text was in one of the states."""
    if seen is None:
        return []
    ends = [time for time, _ in seen.changes[1:]] + [max(seen.until, seen.changes[-1][0])]
    return merged([(time, end) for (time, name), end in zip(seen.changes, ends) if name in states], timedelta(0))

def limit_spans(means: list[tuple[datetime, float]], condition: Condition, step: timedelta) -> tuple[list[Span], list[tuple[datetime, float]]]:
    """When the means of a stream of numbers, one per `step`, were beyond the limit of the condition, and those means."""
    hits = [(time, value) for time, value in means if value is not None
            and (condition.above is None or value > condition.above) and (condition.below is None or value < condition.below)]
    # A stream with a reading every few minutes still has one stretch, not one per reading
    return merged([(time, time + step) for time, _ in hits], step), hits

def recording_gaps(address: str, uri: str, start: datetime, end: datetime, longer: timedelta) -> list[Span]:
    """When a stream that always has readings had none for longer than `longer`, between start and end. The edges of
    the window count, up to the newest reading the stream has at all: after that nothing is missing yet."""
    step = min(timedelta(minutes=5), longer / 2)
    window = {"uri": uri, "end": end.isoformat()}
    rows = read_timeseries(address, every=f"{int(step.total_seconds())}s", aggregate="count", start=start.isoformat(), **window)
    times = [time for time, _ in rows]
    after = read_timeseries(address, uri=uri, start=end.isoformat(), limit=1, order="asc")
    edges = [start - step, *times, *([end] if after else [])]
    gaps = [(before + step, later) for before, later in zip(edges, edges[1:]) if later - before - step > longer]
    # The bucket before a gap ends up to a whole bucket after the last reading: say when that reading was
    exact = []
    for gap_start, gap_end in gaps:
        last = read_timeseries(address, uri=uri, start=(gap_start - step).isoformat(), end=gap_start.isoformat(), limit=1, order="desc")
        first = read_timeseries(address, uri=uri, start=gap_end.isoformat(), limit=1, order="asc")
        exact.append((last[0][0] if last else gap_start, min(first[0][0], end) if first else gap_end))
    return merged(exact, step)  # a restart that failed after a few readings does not make it two

# ---------- events ----------

def _said(signals: Signals, rule: Rule, hits: dict[int, list[tuple[datetime, float]]], span: Span) -> str:
    """What the conditions of a rule read during one event: 'UF feed pressure up to 23.4 psi'."""
    parts = []
    for index, condition in enumerate(rule.conditions):
        stream = signals.get(condition.signal)
        name = (stream or {}).get("label") or condition.signal
        values = [value for time, value in hits.get(index, []) if span[0] <= time < span[1]]
        if condition.state is not None:
            parts.append(f"{name}: {' or '.join(condition.state)}")
        elif values:
            extreme, word = (max(values), "up to") if condition.above is not None else (min(values), "down to")
            parts.append(f"{name} {word} {extreme:.3g} {(stream or {}).get('unit_name') or ''}".strip())
    return "; ".join(parts)

def find_events(acq: Any, site: Site, streams: list[dict], start: datetime, end: datetime) -> dict:
    """The events and the operator notes between start and end, oldest first."""
    signals = Signals(acq, site, streams)
    beat = signals.uri(site.gaps.signal) if site.gaps else None
    rules = [rule for rule in site.rules if all(signals.uri(condition.signal) for condition in rule.conditions)]
    conditions = [condition for rule in rules for condition in rule.conditions]
    step = check_step(end - start)
    # The signals of all the rules are read together: those with a state, and those with a limit
    with ThreadPoolExecutor(READERS) as pool:
        gone = pool.submit(recording_gaps, acq.address, beat, start, end, timedelta(minutes=site.gaps.minutes)) if beat else None
        texts = pool.submit(read_states, acq.address, [signals.uri(one.signal) for one in conditions if one.state is not None], start, end)
        numbers = pool.submit(read_many, acq.address, [signals.uri(one.signal) for one in conditions if one.state is None],
                              start=start.isoformat(), end=end.isoformat(), every=f"{int(step.total_seconds())}s")
        gaps, seen, means = gone.result() if gone else [], texts.result(), numbers.result()
    events = []
    for rule in rules:
        spans: list[Span] | None = None
        hits = {}
        for index, condition in enumerate(rule.conditions):
            uri = signals.uri(condition.signal)
            if condition.state is not None:
                held = state_spans(seen[uri], condition.state)
            else:
                held, hits[index] = limit_spans(means[uri], condition, step)
            spans = held if spans is None else overlap(spans, held)
        # A state does not go on while nothing is recorded, though no change of it is seen
        lasting = [span for span in merged(without(spans or [], gaps), timedelta(minutes=rule.merge_minutes))
                   if span[1] - span[0] >= timedelta(minutes=rule.minutes)]
        events += [_event(rule.id, rule.label, rule.severity, span, _said(signals, rule, hits, span), rule.why, rule.words)
                   for span in lasting[-MAX_EVENTS:]]
    if gaps:
        reasons = shutdown_reasons(site)
        for gap in gaps:
            reason = reason_at(reasons, gap[0])
            events.append(_event("gap", site.gaps.label, site.gaps.severity, gap,
                                 f"Stopped with the reason: {reason}" if reason else "", site.gaps.why, site.gaps.words))
    events.sort(key=lambda event: event["start"])
    written = read_notes(site)
    for event in events:
        event["related"] = sorted({other["label"] for other in events if other is not event and other["rule"] != event["rule"]
                                   and other["start"] <= event["start"] <= other["end"] + RELATED})
        event["notes"] = _notes_about(written, event)
    return {
        "events": [{**{key: value for key, value in event.items() if key != "words"},
                    "start": event["start"].isoformat(), "end": event["end"].isoformat()} for event in events],
        "notes": [{"time": time.isoformat(), "text": text} for time, text in written if start <= time <= end],
    }

def _event(rule: str, label: str, severity: str, span: Span, detail: str, why: str, words: str | None) -> dict:
    return {"id": f"{rule}@{span[0].isoformat()}", "rule": rule, "label": label, "severity": severity,
            "start": span[0], "end": span[1], "detail": detail, "why": why, "words": words}

def _notes_about(written: list[tuple[datetime, str]], event: dict) -> list[dict]:
    """The operator notes from around an event: first those that use the words of its rule, then the nearest ones."""
    near = [(time, text) for time, text in written if event["start"] - NOTES_BEFORE <= time <= event["end"] + NOTES_AFTER]
    about = re.compile(event["words"], re.IGNORECASE) if event["words"] else None
    def rank(note):
        time, text = note
        away = max(event["start"] - time, time - event["end"], timedelta(0))
        return (0 if about and about.search(text) else 1, away)
    best = sorted(near, key=rank)[:MAX_NOTES]
    return [{"time": time.isoformat(), "text": text, "match": bool(about and about.search(text))} for time, text in best]

# ---------- what else changed ----------

def event_context(acq: Any, site: Site, streams: list[dict], rule_id: str, start: datetime, end: datetime) -> list[dict]:
    """What the context signals of a rule read before, during and after an event, so that one can see what it came
    from and what ended it."""
    signals = Signals(acq, site, streams)
    rule = next((rule for rule in site.rules if rule.id == rule_id), None)
    names = rule.context if rule else site.gaps.context if site.gaps and rule_id == "gap" else []
    names = [name for name in names if signals.uri(name)]
    uris = [signals.uri(name) for name in names]
    parts = {"before": (start - AROUND, start), "during": (start, max(end, start + timedelta(seconds=1))), "after": (end, end + AROUND)}
    with ThreadPoolExecutor(READERS) as pool:
        levels = dict(zip(parts, pool.map(lambda span: typical(acq.address, uris, *span), parts.values())))
    return [{"point": signals.get(name)["point"], "label": signals.get(name)["label"], "unit": signals.get(name).get("unit_name"),
             **{part: levels[part][uri] for part in parts}} for name, uri in zip(names, uris)]

def typical(address: str, uris: list[str], start: datetime, end: datetime) -> dict[str, float | str | None]:
    """What each stream typically read in a stretch of time, by URI: the middle one of its bucket means or, for text,
    the state it was in the longest. None with no reading."""
    step = max(int((end - start).total_seconds() / 60), 1)
    means = read_many(address, uris, start=start.isoformat(), end=end.isoformat(), every=f"{step}s")
    found: dict[str, float | str | None] = {}
    for uri, rows in means.items():
        values = sorted(value for _, value in rows if value is not None)
        found[uri] = values[len(values) // 2] if values else None
    for uri, seen in read_states(address, [uri for uri in uris if found[uri] is None], start, end).items():
        held: dict[str, float] = {}
        for (time, name), (later, _) in zip(seen.changes, [*seen.changes[1:], (end, "")]) if seen else []:
            held[name] = held.get(name, 0.0) + (later - time).total_seconds()
        found[uri] = max(held, key=lambda name: held[name]) if held else None
    return found
