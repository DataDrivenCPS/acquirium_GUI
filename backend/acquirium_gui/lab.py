"""Lab results: reads a workbook of them into Acquirium as streams, and judges the sensors against them.

A lab stream is an ordinary stream of Acquirium with the data source 'Lab', one per place and parameter. How the
workbook's codes and columns become places and parameters is in the site profile ([lab]). To import a workbook:

    python -m acquirium_gui.lab results.xlsx --site sites/plant.toml --address http://127.0.0.1:8000

Importing it again replaces nothing and doubles nothing: a sample is stored under its time.
"""
import argparse
import statistics
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from .events import overlap, state_spans
from .series import MAX_CHANGES, READERS
from .site import Lab, LabPlace, Multiplexer, Signal, Signals, Site, full_label, lab_name, load_site
from .timeseries import read_timeseries

# How many streams are declared in one request: Acquirium refuses a graph update that is much longer
REGISTER_AT_ONCE = 8

Reading = float | str  # a number, or '<0.20' for a result under what the lab can detect

# ---------- the workbook ----------

def tables(rows: list[tuple], lab: Lab) -> list[dict]:
    """The samples of a sheet, each as {heading: cell}. A sheet can hold several tables below each other, each with
    its own headings: every row that has the headings of the time and the place starts a new one.
    Fixes: a real sheet puts its columns in another order from its second table on, so reading it by the first
    row's headings took total nitrogen for TOC and DOC for ammonia."""
    heading, samples = None, []
    for row in rows:
        if lab.time in row and lab.place in row:
            heading = row
        elif heading and any(cell is not None for cell in row):
            samples.append({name: cell for name, cell in zip(heading, row) if name is not None})
    return samples

def collect(samples: list[dict], lab: Lab) -> tuple[dict[tuple[LabPlace, str], dict[datetime, Reading]], dict[str, int]]:
    """The results by (place, parameter) and time, and how many samples were left out, by the reason. Samples of
    one place at one moment (replicates, or a row that is in the sheet twice) become their mean."""
    found: dict[tuple[str, int | None, str], dict[datetime, list[Reading]]] = defaultdict(lambda: defaultdict(list))
    left: dict[str, int] = defaultdict(int)
    for sample in samples:
        code, time = sample.get(lab.place), sample.get(lab.time)
        if code in lab.skip:
            left[f"{code}: skipped by the site profile"] += 1
        elif code not in lab.places:
            left[f"{code}: not in the site profile"] += 1
        elif not isinstance(time, datetime):
            left[f"{code}: no readable time"] += 1
        else:
            place = lab.places[code]
            for name, column in lab.columns.items():
                value = _reading(sample.get(name))
                if value is not None:
                    found[(place.location, place.number, column.parameter)][time.replace(tzinfo=timezone.utc)].append(value)
    return {(LabPlace(location=location, number=number), parameter): {time: _mean(values) for time, values in sorted(times.items())}
            for (location, number, parameter), times in found.items()}, dict(left)

def _reading(cell: Any) -> Reading | None:
    if isinstance(cell, bool) or cell is None:
        return None
    if isinstance(cell, (int, float)):
        return float(cell)
    text = str(cell).replace(" ", "")
    return text if detection_limit(text) is not None else None

def detection_limit(value: Any) -> float | None:
    """0.2 for '<0.20'; None for anything else."""
    if isinstance(value, str) and value.startswith("<"):
        try:
            return float(value[1:])
        except ValueError:
            pass
    return None

def _mean(values: list[Reading]) -> Reading:
    numbers = [value for value in values if isinstance(value, float)]
    return statistics.fmean(numbers) if numbers else values[0]

def import_workbook(acq: Any, site: Site, path: Path, dry_run: bool = False) -> dict:
    """Stores the results of a workbook in Acquirium. Returns what was stored: {'streams': {label: samples}, 'left out': ...}."""
    import openpyxl  # only an import needs it
    lab = _lab(site)
    sheets = openpyxl.load_workbook(path, data_only=True, read_only=True)
    samples = [sample for sheet in sheets for sample in tables(list(sheet.iter_rows(values_only=True)), lab)]
    results, left = collect(samples, lab)
    columns = {column.parameter: column for column in lab.columns.values()}
    stored = {}
    streams, rows = [], []
    for (place, parameter), readings in results.items():
        name = lab_name(place, parameter)
        label = f"{full_label(site, place.location, place.number, parameter) or name} (lab)"
        column = columns[parameter]
        streams.append({"property_uri": f"{lab.uri}{name}", "source_id": lab.source_id, "stream_name": name, "label": label,
                        "data_source": "Lab", "unit": column.unit, "quantity_kind": column.quantity_kind,
                        **({"substance": column.substance} if column.substance else {})})
        rows.append((name, list(readings.items())))
        stored[label] = len(readings)
    if not dry_run:
        for first in range(0, len(streams), REGISTER_AT_ONCE):
            acq.register_streams(streams[first:first + REGISTER_AT_ONCE])
        for name, readings in rows:
            acq.insert_timeseries(lab.source_id, name, readings)
    return {"streams": stored, "left out": left}

def _lab(site: Site) -> Lab:
    if site.lab is None:
        raise ValueError("The site profile has no [lab] table")
    return site.lab

# ---------- samples for the plot ----------

def lab_samples(acq: Any, points: list[str], start: datetime, end: datetime) -> dict[str, list[dict]]:
    """The results of lab streams between start and end, each on its own (a plot of sensors has means of buckets):
    {point: [{time, value, below}]}. `below` says that the result is under the detection limit, which is then the value."""
    def read(point: str) -> list[dict]:
        window = {"uri": acq.client.node_uri(point), "start": start.isoformat(), "end": end.isoformat()}
        found = [(time, value, False) for time, value in read_timeseries(acq.address, value_mode="numeric", **window) if value is not None]
        found += [(time, detection_limit(text), True) for time, text in read_timeseries(acq.address, value_mode="text", **window)
                  if detection_limit(text) is not None]
        return [{"time": time.isoformat(), "value": value, "below": below} for time, value, below in sorted(found)]
    with ThreadPoolExecutor(READERS) as pool:
        return dict(zip(points, pool.map(read, points)))

# ---------- sensor against lab ----------

def lab_check(acq: Any, site: Site, streams: list[dict], start: datetime, end: datetime) -> dict:
    """Every lab result between start and end that a sensor measures as well, with what the sensor read around that
    time and how far off it was. A sensor that read exactly the same all that time was not measuring (an analyzer
    that takes turns between places keeps the last value of the others), so it is not judged but called 'held'."""
    lab = _lab(site)
    signals = Signals(acq, site, streams)
    results = [stream for stream in streams if stream["lab"] and stream["parameter"] is not None]
    around = timedelta(minutes=lab.window_minutes)
    first, last = start - around, end + around

    # Which sensor to look at for each lab stream, and only while a valve let the water of that place through (None:
    # always). Where a shared analyzer serves the place it goes before the place's own stream, which only repeats it.
    pairs: list[tuple[dict, dict, Multiplexer | None]] = []
    for result in results:
        shared = [multiplexer for multiplexer in lab.multiplexers
                  if multiplexer.parameter == result["parameter"] and result["number"] is None
                  and result["location"] in multiplexer.valves.values() and signals.uri(multiplexer.signal)]
        pairs += [(result, signals.get(multiplexer.signal), multiplexer) for multiplexer in shared]
        pairs += [(result, sensor, None) for sensor in _sensors(site, streams, result)]
    samples = lab_samples(acq, sorted({result["point"] for result, _, _ in pairs}), start, end)
    pairs = [pair for pair in pairs if samples[pair[0]["point"]]]
    sensors = {sensor["point"]: acq.client.node_uri(sensor["point"]) for _, sensor, _ in pairs}
    valves = [(multiplexer, valve) for multiplexer in lab.multiplexers for valve in multiplexer.valves if signals.uri(valve)]
    with ThreadPoolExecutor(READERS) as pool:
        # one read of the whole stretch for each sensor is far quicker than one for each sample
        read = dict(zip(sensors, pool.map(lambda uri: _levels(acq.address, uri, first, last), sensors.values())))
        turns = list(pool.map(lambda pair: _open(acq.address, signals.uri(pair[1]), max(first, _since(pair[0].since)), last), valves))

    rows: dict[tuple[str, str], dict] = {}
    for result, sensor, multiplexer in pairs:
        let_through = None if multiplexer is None else sorted(
            span for (owner, valve), spans in zip(valves, turns)
            if owner is multiplexer and multiplexer.valves[valve] == result["location"] for span in spans)
        for sample in samples[result["point"]]:
            time = datetime.fromisoformat(sample["time"])
            spans = [(time - around, time + around)]
            if let_through is not None:
                if not any(a <= time < b for a, b in let_through):
                    continue  # the analyzer was on another place when the sample was taken
                spans = overlap(spans, let_through)
            levels = [level for at, level in read[sensor["point"]].items() if any(a <= at < b for a, b in spans)]
            row = _judged(lab, result, sensor, sample, levels)
            rows.setdefault((result["point"], sample["time"]), row)  # the first sensor of the place that has an answer
    ordered = sorted(rows.values(), key=lambda row: (row["lab_label"], row["time"]))
    return {"tolerance_percent": lab.tolerance_percent, "window_minutes": lab.window_minutes, "rows": ordered}

# The buckets a sensor is read in to be compared with the lab
LEVEL_SECONDS = 300

def _levels(address: str, uri: str, start: datetime, end: datetime) -> dict[datetime, tuple[float, float, float]]:
    """The mean, lowest and highest reading of a sensor in each 5 minutes, by the start of those."""
    window = {"uri": uri, "start": start.isoformat(), "end": end.isoformat(), "every": f"{LEVEL_SECONDS}s"}
    means, lows, highs = (dict(read_timeseries(address, aggregate=aggregate, **window)) for aggregate in ("mean", "min", "max"))
    return {time: (mean, lows[time], highs[time]) for time, mean in means.items()
            if mean is not None and lows.get(time) is not None and highs.get(time) is not None}

def _judged(lab: Lab, result: dict, sensor: dict, sample: dict, levels: list[tuple[float, float, float]]) -> dict:
    """One lab result beside its sensor. off_percent is how far the sensor was above (or, below 0, under) the lab."""
    read = statistics.median(mean for mean, _, _ in levels) if levels else None
    held = bool(levels) and min(low for _, low, _ in levels) == max(high for _, _, high in levels)
    off = None
    if read is None:
        verdict = "no reading"
    elif held:
        verdict = "held"
    elif sample["below"] or not sample["value"]:
        verdict = "below detection"
    else:
        off = (read - sample["value"]) / sample["value"] * 100
        verdict = "ok" if abs(off) <= lab.tolerance_percent else "off"
    return {"location": result["location"], "parameter": result["parameter"], "lab_point": result["point"], "lab_label": result["label"],
            "sensor_point": sensor["point"], "sensor_label": sensor["label"], "time": sample["time"], "lab": sample["value"],
            "below": sample["below"], "sensor": read, "off_percent": off, "verdict": verdict}

def _sensors(site: Site, streams: list[dict], result: dict) -> list[dict]:
    """The sensors that measure what a lab stream does: the same parameter at the same place."""
    return [stream for stream in streams if not stream["lab"] and not stream["hidden"]
            and site.signals.get(stream["signal"] or stream["model_label"] or "", Signal()).compare
            and all(stream[key] == result[key] for key in ("location", "number", "parameter"))]

def _since(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)

def _open(address: str, uri: str, start: datetime, end: datetime) -> list[tuple[datetime, datetime]]:
    """When a valve was ON between start and end."""
    if start >= end:
        return []
    window = {"uri": uri, "start": start.isoformat(), "end": end.isoformat(), "value_mode": "text"}
    newest = read_timeseries(address, limit=1, order="desc", **window)
    changes = read_timeseries(address, changes_only=True, limit=MAX_CHANGES, order="desc", **window)
    return state_spans(changes[::-1], newest[0][0], ["ON"]) if newest else []

def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m acquirium_gui.lab", description="Import a workbook of lab results into Acquirium")
    parser.add_argument("workbook", type=Path)
    parser.add_argument("--site", required=True, type=Path, help="the site profile that says how to read it")
    parser.add_argument("--address", required=True, help="the Acquirium server to store the results in")
    parser.add_argument("--dry-run", action="store_true", help="only say what would be stored")
    args = parser.parse_args(argv)
    import acquirium
    summary = import_workbook(acquirium.init(address=args.address), load_site(args.site), args.workbook, args.dry_run)
    for label, count in summary["streams"].items():
        print(f"{count:4}  {label}")
    print(f"{sum(summary['streams'].values())} results in {len(summary['streams'])} streams{' (dry run: nothing stored)' if args.dry_run else ''}")
    for reason, count in summary["left out"].items():
        print(f"left out {count:3}  {reason}")

if __name__ == "__main__":
    main()
