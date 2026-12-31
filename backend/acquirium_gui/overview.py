"""The plant at one moment: what each part of it was doing and since when, what it measured, and which alarms were on.

The site profile says which signals tell that ([[overview]]). The moment is the newest reading or, to look back, any
time before it."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any
from .events import find_events
from .series import READERS
from .site import Signals, Site
from .timeseries import read_many, read_states, state_name

# How far back the beginning of a state is looked for. Most began in the first stretch; reading the second takes longer.
STATES_BACK = timedelta(days=2)
STATES_FAR_BACK = timedelta(days=30)
# How far back alarms are listed
EVENTS_BACK = timedelta(days=7)
# The small curve beside a value: the day before the moment, in means of so many seconds
CURVE = timedelta(days=1)
CURVE_SECONDS = 1800
# A signal whose newest reading is this much older than the moment has stopped arriving
LATE = timedelta(hours=1)
# An alarm that ended this shortly before the moment is still on: its last bucket ends a little early
STILL_ON = timedelta(minutes=15)

def newest_moment(acq: Any, site: Site, streams: list[dict], at: datetime | None = None) -> datetime | None:
    """The time of the newest reading there is, up to `at` where one is given; None without any. It is the one of the
    signal that shows the plant is recording, where the profile names one: reading all of them takes much longer."""
    signals = Signals(acq, site, streams)
    beat = signals.uri(site.gaps.signal) if site.gaps else None
    uris = [beat] if beat else [signals.uri(name) for part in site.overview for name in (*part.states, *part.values) if signals.uri(name)]
    until = {"end": _after(at)} if at else {}  # the end of a stretch of time is not part of it, but the moment asked for is
    newest = read_many(acq.address, uris, limit=1, order="desc", value_mode="typed", **until)
    return max((rows[0][0] for rows in newest.values() if rows), default=None)

def plant_overview(acq: Any, site: Site, streams: list[dict], now: datetime) -> dict:
    """The parts of the plant in the order of the profile, each with its states and values at `now`, and the events of
    the week before."""
    signals = Signals(acq, site, streams)
    states = {name: signals.uri(name) for part in site.overview for name in part.states if signals.uri(name)}
    values = {name: signals.uri(name) for part in site.overview for name in part.values if signals.uri(name)}
    end = _after(now)
    start = datetime.fromtimestamp((now - CURVE).timestamp() // CURVE_SECONDS * CURVE_SECONDS, timezone.utc)
    with ThreadPoolExecutor(READERS) as pool:
        since = pool.submit(_states_since, acq.address, list(states.values()), now)
        latest = pool.submit(_latest, acq.address, list(values.values()), now)
        curves = pool.submit(read_many, acq.address, list(values.values()), start=start.isoformat(), end=end, every=f"{CURVE_SECONDS}s")
        happened = pool.submit(find_events, acq, site, streams, now - EVENTS_BACK, datetime.fromisoformat(end))
        states_seen, newest, curve, events = since.result(), latest.result(), curves.result(), happened.result()["events"]

    def about(name: str) -> dict:
        stream = signals.get(name)
        return {"point": stream["point"], "label": stream["label"], "unit": stream.get("unit_name")}

    def state(name: str) -> dict:
        read, began, longer = states_seen[states[name]]
        return {**about(name), "state": read, "since": began.isoformat() if began else None, "longer": longer}

    def value(name: str) -> dict:
        time, read = newest[values[name]][0] if newest[values[name]] else (None, None)
        line = [mean for _, mean in curve[values[name]] if mean is not None]
        return {**about(name), "value": read, "time": time.isoformat() if time else None, "late": time is None or now - time > LATE,
                "curve": [[at.isoformat(), mean] for at, mean in curve[values[name]] if mean is not None],
                # A sensor that reads exactly the same all day is off, held or broken more often than right
                "still": len(line) > 2 and min(line) == max(line)}

    return {
        "at": now.isoformat(),
        "parts": [{"label": part.label, "states": [state(name) for name in part.states if name in states],
                   "values": [value(name) for name in part.values if name in values]} for part in site.overview],
        "events": [{**event, "on": datetime.fromisoformat(event["end"]) >= now - STILL_ON} for event in reversed(events)],
        "days": EVENTS_BACK.days,
    }

def _after(moment: datetime) -> str:
    """The end of a stretch of time that has the moment in it."""
    return (moment + timedelta(microseconds=1)).isoformat()

def _latest(address: str, uris: list[str], now: datetime) -> dict[str, list[tuple[datetime, Any]]]:
    """The newest reading of each stream up to now: looked for in the last day, and then ever, for those that have none there."""
    asked = {"end": _after(now), "limit": 1, "order": "desc"}
    found = read_many(address, uris, start=(now - CURVE).isoformat(), **asked)
    return found | read_many(address, [uri for uri in uris if not found[uri]], **asked)

def _states_since(address: str, uris: list[str], now: datetime) -> dict[str, tuple[str | None, datetime | None, bool]]:
    """The state each stream is in at `now`, since when, and whether it can be longer: its beginning was not found.
    (None, None, False) for a stream without text in all that time."""
    end = datetime.fromisoformat(_after(now))
    seen = read_states(address, uris, now - STATES_BACK, end)
    found = {uri: (one.changes[-1][1], one.changes[-1][0], False) for uri, one in seen.items() if one and len(one.changes) > 1}
    # The others did not change in that time. Their newest change is looked for further back; the first reading there
    # counts as one, so one from the very beginning of the stretch means that it was longer ago.
    rest = [uri for uri in uris if uri not in found]
    first = now - STATES_FAR_BACK
    earlier = read_many(address, rest, start=first.isoformat(), end=_after(now), value_mode="text", changes_only=True, limit=1, order="desc")
    for uri in rest:
        if not earlier[uri]:
            found[uri] = (None, None, False)
            continue
        began, text = earlier[uri][0]
        same = seen[uri]
        if same and began > same.changes[0][0]:  # only a detail in the text changed since: a countdown, not the state
            found[uri] = (same.changes[0][1], same.changes[0][0], True)
        else:
            found[uri] = (state_name(str(text)), began, began - first < LATE)
    return found
