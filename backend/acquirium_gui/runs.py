"""How the filters of a plant do from one backwash to the next: how long each run was, how much water it treated, and
whether the filter clogged.

A filter is a unit with a state, a flow, and a valve that a controller opens further when the filter lets less water
through ([filters] in the site profile). Few plants measure the pressure over a filter. The flow for each percent the
valve is open takes its place here: at the same flow, a valve that has to open further means a filter that is clogging."""
import statistics
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import Any
from .events import Span, merged, overlap, state_spans
from .lab import lab_samples
from .series import READERS
from .shared import shared_columns
from .site import Filters, FilterUnit, FilterWater, Signals, Site
from .timeseries import States, read_many, read_states

# The buckets the flow is read in, by how long the window is: (up to this long, seconds)
STEP_SECONDS = ((timedelta(days=100), 600), (timedelta(days=400), 1800))
# Runs are followed this far beyond the window, so that the first and the last are whole
BEYOND = timedelta(days=7)
# Two parts of a backwash with a pause this short between them are one backwash
PAUSE = timedelta(minutes=10)
# The beginning and the end of a run that are compared: a tenth of it each, but at least this long. The first hour or so
# is unlike the rest, since the other filters are backwashed then and this one takes their water.
EDGE = timedelta(hours=2)
EDGE_SHARE = 0.1
# Flow and opening are only compared when one of the two stayed about the same: a valve does not let through twice as
# much when it is open twice as far
ALIKE = 0.1
# Another state is named with a run when the filter was in it for this many hours
ALSO_HOURS = 2
# The most points of the curve of one run
CURVE_POINTS = 150
# How a flow becomes a volume: the unit of the volume, and litres in one of them
VOLUMES = {"GPM": ("gal", 3.785), "gal/min": ("gal", 3.785), "L/min": ("L", 1.0), "LPM": ("L", 1.0)}
# Units in which a volume times a concentration is a mass (grams in a cubic metre)
CONCENTRATIONS = ("mg/L", "ppm")

Rows = list[tuple[datetime, Any]]

def filter_runs(acq: Any, site: Site, streams: list[dict], start: datetime, end: datetime) -> dict:
    """The runs of each filter that have a part between start and end, oldest first."""
    if site.filters is None:
        raise ValueError("The site profile has no [filters] table")
    filters, signals = site.filters, Signals(acq, site, streams)
    units = [unit for unit in filters.units if signals.uri(unit.state) and signals.uri(unit.flow)]
    first, last = start - BEYOND, end + BEYOND
    step = timedelta(seconds=next((seconds for limit, seconds in STEP_SECONDS if end - start <= limit), 3600))
    numbers = [signals.uri(name) for unit in units for name in (unit.flow, unit.valve) if name and signals.uri(name)]
    with ThreadPoolExecutor(READERS) as pool:
        states = pool.submit(read_states, acq.address, [signals.uri(unit.state) for unit in units], first, last)
        means = pool.submit(read_many, acq.address, numbers, start=first.isoformat(), end=last.isoformat(), every=f"{int(step.total_seconds())}s")
        waters = list(pool.map(lambda water: _water(acq, site, streams, signals, water, first, last, step), filters.water))
        seen, read = states.result(), means.result()

    flow_unit = next((signals.get(unit.flow).get("unit_name") for unit in units), None)
    volume_unit, litres = VOLUMES.get(flow_unit or "", (None, None))
    found = []
    for unit in units:
        flow = [row for row in read[signals.uri(unit.flow)] if row[1] is not None]
        opening = dict(read.get(signals.uri(unit.valve) if unit.valve else None, []))
        washes = backwashes(filters, seen[signals.uri(unit.state)])
        runs = [_run(filters, span, flow, opening, step, volume_unit is not None) for span in between(washes, first, last) if span[0] < end and span[1] > start]
        runs = [run for run in runs if run is not None]
        for run in runs:
            run["water"] = [_during(water, run, litres) for water in waters]
            run["also"] = _also(filters, seen[signals.uri(unit.state)], (run["start"], run["end"]))
            run["whole"] = [any(run["start"] == wash[1] for wash in washes), any(run["end"] == wash[0] for wash in washes)]
        found.append({"label": unit.label, "points": [signals.get(name)["point"] for name in (unit.state, unit.flow, unit.valve) if name and signals.get(name)],
                      "runs": [{**run, "start": run["start"].isoformat(), "end": run["end"].isoformat()} for run in runs]})
    return {"flow_unit": flow_unit, "volume_unit": volume_unit, "area": filters.area, "area_unit": filters.area_unit,
            "clogged_percent": filters.clogged_percent, "units": found}

def backwashes(filters: Filters, seen: States | None) -> list[Span]:
    """When a filter was backwashed. One that was broken off before the water went through it is none."""
    spans = merged(state_spans(seen, filters.backwash), PAUSE)
    washed = state_spans(seen, filters.washed or filters.backwash)
    return [span for span in spans if overlap([span], washed)]

def between(washes: list[Span], first: datetime, last: datetime) -> list[Span]:
    """The stretches of time from one backwash to the next, with those before the first and after the last of them."""
    starts, ends = [first, *(wash[1] for wash in washes)], [*(wash[0] for wash in washes), last]
    return [(start, end) for start, end in zip(starts, ends) if start < end]

def _run(filters: Filters, span: Span, flow: Rows, opening: dict[datetime, float], step: timedelta, summed: bool) -> dict | None:
    """One run by the means that lie in it; None for one in which no water flowed. A filter in standby, or one the
    control system says nothing about, adds nothing to the hours and the volume."""
    rows = [(time, value, opening.get(time)) for time, value in flow if span[0] <= time and time + step <= span[1] and value >= filters.min_flow]
    if not rows:
        return None
    minutes = step.total_seconds() / 60
    edge = max(round(len(rows) * EDGE_SHARE), round(EDGE / step))
    head, tail = (rows[:edge], rows[-edge:]) if len(rows) >= 3 * edge else ([], [])
    flows, valves = [_middle(part, 1) for part in (head, tail)], [_middle(part, 2) for part in (head, tail)]
    return {
        "start": span[0], "end": span[1],
        "hours": round(len(rows) * minutes / 60, 2),
        "volume": sum(value for _, value, _ in rows) * minutes if summed else None,
        "flow": _middle(rows, 1), "flows": flows, "valves": valves,
        "change_percent": _change(flows, valves),
        "curve": _curve(rows, span[0]),
    }

def _also(filters: Filters, seen: States | None, span: Span) -> list[dict]:
    """What else the filter was in during a run than normal use, and for how many hours: standby, or manual control."""
    names = {name for _, name in seen.changes} - {*filters.run, *filters.backwash} if seen else set()
    hours = {name: sum((end - start) / timedelta(hours=1) for start, end in overlap([span], state_spans(seen, [name]))) for name in names}
    return [{"state": name, "hours": round(held, 1)} for name, held in sorted(hours.items(), key=lambda one: -one[1]) if held >= ALSO_HOURS]

def _middle(rows: list[tuple], column: int) -> float | None:
    values = [row[column] for row in rows if row[column] is not None]
    return statistics.median(values) if values else None

def _change(flows: list[float | None], valves: list[float | None]) -> float | None:
    """How much more (or, below 0, less) flow each percent of opening gave at the end of a run than at its beginning.
    None where that says nothing: without a valve, or when flow and opening both went up or both went down."""
    if any(not value for value in (*flows, *valves)):
        return None
    more_flow, more_open = flows[1] / flows[0] - 1, valves[1] / valves[0] - 1
    if min(abs(more_flow), abs(more_open)) > ALIKE and (more_flow > 0) == (more_open > 0):
        return None
    return ((1 + more_flow) / (1 + more_open) - 1) * 100

def _curve(rows: list[tuple], start: datetime) -> list[list[float | None]]:
    """The run as [hours since the backwash, flow, opening], each point the middle of a whole number of hours."""
    length = (rows[-1][0] - start) / timedelta(hours=1)
    every = max(1, int(length / CURVE_POINTS) + 1)
    parts: dict[int, list[tuple]] = {}
    for row in rows:
        parts.setdefault(int((row[0] - start) / timedelta(hours=every)), []).append(row)
    return [[(part + 0.5) * every, _middle(mine, 1), _middle(mine, 2)] for part, mine in parts.items()]

# ---------- what went in and what came out ----------

def _water(acq: Any, site: Site, streams: list[dict], signals: Signals, water: FilterWater, first: datetime, last: datetime, step: timedelta) -> dict:
    """What the sensors and the lab read of the water before and after the filters, all the time from first to last."""
    sides = {}
    for side in ("before", "after"):
        stream = signals.get(getattr(water, side))
        if stream is None:
            sides[side] = {"sensor": [], "lab": [], "stream": None}
            continue
        shared = shared_columns(acq, site, streams, [stream["point"]], first, last, step).get(stream["point"])
        sensor = shared[2]["mean"] if shared else read_many(
            acq.address, [signals.uri(stream["point"])], start=first.isoformat(), end=last.isoformat(), every=f"{int(step.total_seconds())}s")[signals.uri(stream["point"])]
        lab = [one["point"] for one in streams if one["lab"] and all(one[key] == stream[key] for key in ("location", "number", "parameter"))]
        samples = [sample for found in lab_samples(acq, lab, first, last).values() for sample in found] if lab else []
        sides[side] = {"sensor": [row for row in sensor if row[1] is not None], "stream": stream,
                       "lab": [(datetime.fromisoformat(sample["time"]), sample["value"]) for sample in samples if not sample["below"]]}
    return {"label": water.label, **sides}

def _during(water: dict, run: dict, litres: float | None) -> dict:
    """What went in and came out during one run, and how much of it the filter was given in all (grams), by the lab
    where it took a sample and by the sensor otherwise."""
    def mean(rows: Rows, moving: bool = False) -> float | None:
        values = [value for time, value in rows if run["start"] <= time < run["end"]]
        # A sensor that reads exactly the same all along is not measuring
        return statistics.fmean(values) if values and not (moving and len(values) > 2 and min(values) == max(values)) else None
    read = {source: [mean(water[side][source], source == "sensor") for side in ("before", "after")] for source in ("lab", "sensor")}
    stream = water["before"]["stream"] or water["after"]["stream"] or {}
    given = read["lab"][0] if read["lab"][0] is not None else read["sensor"][0]
    weighs = given is not None and litres is not None and run["volume"] is not None and stream.get("unit_name") in CONCENTRATIONS
    return {"label": water["label"], "unit": stream.get("unit_name"), **read, "grams": run["volume"] * litres * given / 1000 if weighs else None}
