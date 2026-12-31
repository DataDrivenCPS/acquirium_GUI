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
from .series import MAX_CHANGES, READERS, state_name
from .site import Condition, Rule, Signals, Site
from .timeseries import read_timeseries

Span = tuple[datetime, datetime]

# The buckets a numeric condition is checked in, by how long the window is: (up to this long, seconds)
CHECK_SECONDS = ((timedelta(days=7), 60), (timedelta(days=62), 300), (timedelta(days=400), 1800))
# A stream of text is read in at most so many parts of MAX_CHANGES changes; what lies before them is not checked.
# At a reading every 10 seconds a part is 11 days, and takes Acquirium most of a second.
MAX_PARTS = 9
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

def state_spans(changes: list[tuple[datetime, Any]], until: datetime, states: list[str]) -> list[Span]:
    """When a stream of text was in one of the states: each reading holds until the next change, the last one until
    `until`, the newest reading there is."""
    ends = [time for time, _ in changes[1:]] + [max(until, changes[-1][0])] if changes else []
    held = [(time, end) for (time, text), end in zip(changes, ends) if state_name(str(text)) in states]
    return merged(held, timedelta(0))

def _condition_spans(address: str, uri: str, condition: Condition, start: datetime, end: datetime) -> tuple[list[Span], list[tuple[datetime, float]], datetime | None]:
    """When the condition holds between start and end; for a numeric one, the bucket means that say so; and the time
    before which it is not known, for a stream of text with more changes than are read (else None)."""
    window = {"uri": uri, "start": start.isoformat(), "end": end.isoformat()}
    if condition.state is not None:
        newest = read_timeseries(address, value_mode="text", limit=1, order="desc", **window)
        if not newest:
            return [], [], None
        # From the newest back, a part at a time: a text with a countdown in it changes with every reading
        changes: list[tuple[datetime, Any]] = []
        for _ in range(MAX_PARTS):
            part = read_timeseries(address, value_mode="text", changes_only=True, order="desc", limit=MAX_CHANGES, **window)
            changes += part
            if len(part) < MAX_CHANGES:
                return state_spans(changes[::-1], newest[0][0], condition.state), [], None
            window["end"] = part[-1][0].isoformat()
        return state_spans(changes[::-1], newest[0][0], condition.state), [], changes[-1][0]
    step = check_step(end - start)
    means = [(time, value) for time, value in
             read_timeseries(address, every=f"{int(step.total_seconds())}s", aggregate="mean", **window) if value is not None]
    hits = [(time, value) for time, value in means
            if (condition.above is None or value > condition.above) and (condition.below is None or value < condition.below)]
    # A stream with a reading every few minutes still has one stretch, not one per reading
    return merged([(time, time + step) for time, _ in hits], step), hits, None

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
    """The events and the operator notes between start and end, oldest first, and what could not be checked."""
    signals = Signals(acq, site, streams)
    beat = signals.uri(site.gaps.signal) if site.gaps else None
    gaps = recording_gaps(acq.address, beat, start, end, timedelta(minutes=site.gaps.minutes)) if beat else []
    rules = [rule for rule in site.rules if all(signals.uri(condition.signal) for condition in rule.conditions)]
    jobs = [(rule, index, condition) for rule in rules for index, condition in enumerate(rule.conditions)]
    with ThreadPoolExecutor(READERS) as pool:
        answers = list(pool.map(lambda job: _condition_spans(acq.address, signals.uri(job[2].signal), job[2], start, end), jobs))
    events, incomplete = [], []
    for rule in rules:
        spans: list[Span] | None = None
        hits = {}
        for (owner, index, _), (held, values, cut) in zip(jobs, answers):
            if owner is rule:
                if cut is not None:
                    incomplete.append({"label": rule.label, "since": cut.isoformat()})
                spans = held if spans is None else overlap(spans, held)
                hits[index] = values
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
        "incomplete": incomplete,  # the rules that could only be checked from some time on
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
    parts = {"before": (start - AROUND, start), "during": (start, max(end, start + timedelta(seconds=1))), "after": (end, end + AROUND)}
    jobs = [(name, span) for name in names for span in parts.values()]
    with ThreadPoolExecutor(READERS) as pool:
        levels = iter(list(pool.map(lambda job: typical(acq.address, signals.uri(job[0]), *job[1]), jobs)))
    return [{"point": signals.get(name)["point"], "label": signals.get(name)["label"], "unit": signals.get(name).get("unit_name"),
             **{part: next(levels) for part in parts}} for name in names]

def typical(address: str, uri: str, start: datetime, end: datetime) -> float | str | None:
    """What a stream typically read in a stretch of time: the middle one of its bucket means or, for text, the state
    it was in the longest. None with no reading."""
    window = {"uri": uri, "start": start.isoformat(), "end": end.isoformat()}
    step = max(int((end - start).total_seconds() / 60), 1)
    means = sorted(value for _, value in read_timeseries(address, every=f"{step}s", aggregate="mean", **window) if value is not None)
    if means:
        return means[len(means) // 2]
    changes = read_timeseries(address, value_mode="text", changes_only=True, order="desc", limit=MAX_CHANGES, **window)[::-1]
    held: dict[str, float] = {}
    for (time, text), (later, _) in zip(changes, [*changes[1:], (end, None)]):
        name = state_name(str(text))
        held[name] = held.get(name, 0.0) + (later - time).total_seconds()
    return max(held, key=lambda name: held[name]) if held else None
