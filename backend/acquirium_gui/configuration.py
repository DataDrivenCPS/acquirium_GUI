"""How the plant was run, and when that was changed: which of its parts were in use, and the settings of its control system.

Acquirium stores no configuration, so it is worked out from the readings ([configuration] in the site profile). A part is
in use while a signal says so: a flow above a limit, or a state. What operators do by hand and no signal shows, such as a
valve without a sensor, does not come out here; the notes from around a change may say it."""
import re
from bisect import bisect_right
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import Any
from .events import Span, check_step, limit_spans, merged, overlap, recording_gaps, state_spans
from .notes import read_notes
from .series import READERS
from .site import ConfigurationPart, Signals, Site
from .timeseries import read_many, read_states

# A setting that lasted shorter than this was a step on the way to another, or a restart of the control system
SETTING_HELD = timedelta(minutes=10)
# A setting with more changes than this in the window is moved by a controller, not by a person
MAX_CHANGES = 500
# Changes that follow each other this closely are one: a plant is not switched over in a moment
TOGETHER = timedelta(minutes=30)
# The notes a change is shown with: from this long before to this long after it, and at most so many
NOTES_AROUND, MAX_NOTES = timedelta(hours=4), 4

Track = list[tuple[datetime, Any]]  # values, each from its time on until the next

def configuration(acq: Any, site: Site, streams: list[dict], start: datetime, end: datetime) -> dict:
    """What was in use between start and end, as rows of spans, and every change of that or of a setting, oldest first."""
    if site.configuration is None:
        raise ValueError("The site profile has no [configuration] table")
    profile, signals = site.configuration, Signals(acq, site, streams)
    settle = timedelta(hours=profile.settle_hours)
    settings = [stream for stream in streams if _is_setting(profile, stream) and signals.uri(stream["point"])]
    levels = [part.level for part in profile.parts if part.level and signals.uri(part.level)]
    units = [unit for part in profile.parts for unit in part.units if signals.uri(unit.signal)]
    beat = signals.uri(site.gaps.signal) if site.gaps else None
    window, step = {"start": start.isoformat(), "end": end.isoformat()}, check_step(end - start)
    with ThreadPoolExecutor(READERS) as pool:
        gone = pool.submit(recording_gaps, acq.address, beat, start, end, timedelta(minutes=site.gaps.minutes)) if beat else None
        states = pool.submit(read_states, acq.address, [signals.uri(unit.signal) for unit in units if unit.state is not None], start, end)
        means = pool.submit(read_many, acq.address, [signals.uri(unit.signal) for unit in units if unit.state is None], every=f"{int(step.total_seconds())}s", **window)
        values = pool.submit(read_many, acq.address, [*(signals.uri(name) for name in levels), *(signals.uri(stream["point"]) for stream in settings)],
                             value_mode="typed", changes_only=True, limit=MAX_CHANGES + 1, **window)
        gaps, seen, read, moved = gone.result() if gone else [], states.result(), means.result(), values.result()

    # Up to where anything is known: data that ends does not mean that everything was switched off
    newest = min(max([time + step for rows in read.values() for time, _ in rows[-1:]] + [one.until for one in seen.values() if one], default=end), end)
    parts, tracks = [], []
    for part in profile.parts:
        rows, track = [], []
        if part.level in levels:
            stream = signals.get(part.level)
            track = held(moved[signals.uri(part.level)], end, settle)
            rows = [{"label": part.label, "point": stream["point"], "spans": [
                {"start": time.isoformat(), "end": until.isoformat(), "text": _said(value, stream)}
                for (time, value), until in zip(track, [*(time for time, _ in track[1:]), end]) if value]}]
            track = [(time, _said(value, stream) if value else "off") for time, value in track]
        elif part.units:
            running = {}
            for unit in part.units:
                uri = signals.uri(unit.signal)
                if uri is None:
                    continue
                spans = state_spans(seen[uri], unit.state) if unit.state is not None else limit_spans(read[uri], unit, step)[0]
                running[unit.label] = settled(spans, gaps, settle, (start, newest))
                rows.append({"label": f"{part.label} {unit.label}".strip(), "point": signals.get(unit.signal)["point"],
                             "spans": [{"start": a.isoformat(), "end": b.isoformat(), "text": None} for a, b in running[unit.label]]})
            track = in_use(part, running, start, newest) if running else []
        if rows:
            parts.append({"label": part.label, "rows": rows})
            tracks.append((part.label, "part", [row["point"] for row in rows], track))
    for stream in settings:
        rows = moved[signals.uri(stream["point"])]
        if len(rows) <= MAX_CHANGES:
            tracks.append((stream["label"], "setting", [stream["point"]], [(time, _said(value, stream)) for time, value in held(rows, end, SETTING_HELD)]))
    written = read_notes(site)
    return {"start": start.isoformat(), "end": end.isoformat(), "parts": parts,
            "gaps": [{"start": a.isoformat(), "end": b.isoformat()} for a, b in gaps],
            "changes": [{**change, "time": change["time"].isoformat(), "notes": _notes_around(written, change["time"], change["until"]),
                         "until": change["until"].isoformat()} for change in changes(tracks)]}

def _is_setting(profile: Any, stream: dict) -> bool:
    name = stream.get("signal") or ""
    return any(re.search(pattern, name) for pattern in profile.settings) and not any(re.search(pattern, name) for pattern in profile.leave_out)

def _said(value: Any, stream: dict) -> str:
    """A value as it reads in a sentence: '4.5 GPM'."""
    unit = stream.get("unit_name")
    return f"{value:.4g}{f' {unit}' if unit and unit != 'ON/OFF' else ''}" if isinstance(value, float) else str(value)

def held(rows: Track, end: datetime, least: timedelta) -> Track:
    """The values that lasted at least that long, from the first reading on. A control system that restarts writes other
    values for a moment, and a slider passes many on its way."""
    lasting: Track = []
    for (time, value), (until, _) in zip(rows, [*rows[1:], (end, None)]):
        if (until - time >= least or until == end) and (not lasting or lasting[-1][1] != value):
            lasting.append((time, value))
    return lasting

def settled(spans: list[Span], gaps: list[Span], least: timedelta, known: Span) -> list[Span]:
    """When something was in use, without short stops and short tries. While nothing was recorded it is taken to go on
    as before, and so it is beyond the edges of the time that is known: a stop just before one may be a short one."""
    first, last = known
    joined: list[Span] = []
    for start, end in spans:
        if joined:
            stopped = [(joined[-1][1], start)]
            silent = sum((b - a for a, b in overlap(stopped, gaps)), timedelta(0))
            if start - joined[-1][1] - silent <= least:
                joined[-1] = (joined[-1][0], max(end, joined[-1][1]))
                continue
        joined.append((start, end))
    reaching = [(first if start - first <= least else start, last if last - end <= least else end) for start, end in joined]
    return [(start, end) for start, end in reaching if end - start >= least or start == first or end == last]

def in_use(part: ConfigurationPart, running: dict[str, list[Span]], start: datetime, newest: datetime) -> Track:
    """What was in use of a part over time, in words: 'all 4', '1, 3', '3 of 4', 'off'."""
    def words(time: datetime) -> str:
        on = [label for label, spans in running.items() if (index := bisect_right(spans, time, key=lambda span: span[0]) - 1) >= 0 and time < spans[index][1]]
        if not on:
            return "off"
        if len(running) == 1:
            return "in use"
        return f"{len(on)} of {len(running)}" if part.take_turns else f"all {len(on)}" if len(on) == len(running) else ", ".join(on)
    times = sorted({start, *(edge for spans in running.values() for span in spans for edge in span if start < edge < newest)})
    track: Track = []
    for time in times:
        if not track or track[-1][1] != words(time):
            track.append((time, words(time)))
    return track

def changes(tracks: list[tuple[str, str, list[str], Track]]) -> list[dict]:
    """The changes of all the tracks, those that follow each other closely as one: what each was before and after."""
    edges = sorted(((time, index, place) for index, (*_, track) in enumerate(tracks) for place, (time, _) in enumerate(track) if place > 0))
    groups: list[list[tuple[datetime, int, int]]] = []
    for edge in edges:
        if groups and edge[0] - groups[-1][-1][0] <= TOGETHER:
            groups[-1].append(edge)
        else:
            groups.append([edge])
    found = []
    for group in groups:
        items = []
        for index in dict.fromkeys(index for _, index, _ in sorted(group, key=lambda edge: edge[1])):
            places = [place for _, one, place in group if one == index]
            label, kind, points, track = tracks[index]
            before, after = track[places[0] - 1][1], track[places[-1]][1]
            if before != after:  # not one that was put back at once
                items.append({"label": label, "kind": kind, "from": before, "to": after, "points": points})
        if items:
            found.append({"id": f"change@{group[0][0].isoformat()}", "time": group[0][0], "until": group[-1][0], "items": items})
    return found

def _notes_around(written: list[tuple[datetime, str]], start: datetime, end: datetime) -> list[dict]:
    """The operator notes nearest to a change, in the order they were written."""
    near = [note for note in written if start - NOTES_AROUND <= note[0] <= end + NOTES_AROUND]
    nearest = sorted(near, key=lambda note: max(start - note[0], note[0] - end, timedelta(0)))[:MAX_NOTES]
    return [{"time": time.isoformat(), "text": text} for time, text in sorted(nearest)]
