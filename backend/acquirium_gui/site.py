"""The site profile: what the GUI needs to know about one plant that Acquirium's model does not say.

It is a TOML file given with --site (sites/example.toml shows the form). It holds the places and
parameters operators think in, the names they use, the rules that make an alarm, and where their notes and lab
results are. Everything plant-specific belongs in that file; the code here and in events.py, notes.py and lab.py
works for any plant. Without a profile the places and parameters come from Acquirium's model (see fallback).
"""
import re
import tomllib
from collections import Counter
from pathlib import Path
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, PrivateAttr

class SiteError(ValueError):
    """A site profile that cannot be used, with the reason."""

class Part(BaseModel):
    """Base of every table in the profile: an unknown key is an error, so a typo does not go unnoticed."""
    model_config = ConfigDict(extra="forbid")

class Location(Part):
    """A place in the plant, as operators name it. The profile lists them in the order the water passes them."""
    id: str
    label: str
    short: str | None = None  # how it reads in the name of a single valve or pump, where not like its label
    match: list[str] = []  # patterns (regular expressions) of the signal names that sit here

class Parameter(Part):
    """Something that is measured, such as TOC or pressure."""
    id: str
    label: str
    group: str = "Water quality"  # the heading it is listed under
    detail: bool = False  # equipment detail (single valves and pumps), which the page shows only when asked
    match: list[str] = []

class Signal(Part):
    """What the patterns cannot say about one signal; whatever is given here wins over them."""
    location: str | None = None
    parameter: str | None = None
    label: str | None = None
    compare: bool = True  # false for a sensor that is at a place but does not measure the water sampled there

class Pick(Part):
    parameter: str
    locations: list[str] = []  # empty for every place

class View(Part):
    """A ready-made selection of streams, offered as one button."""
    label: str
    pick: list[Pick]
    start: str | None = Field(default=None, alias="from")  # a stretch of time to show them over, as in Opening
    end: str | None = Field(default=None, alias="to")

class Opening(Part):
    """The stretch of time the page opens with, in the plant's clock ('2026-08-10T00:00')."""
    start: str = Field(alias="from")
    end: str = Field(alias="to")

class Condition(Part):
    """One thing a rule looks for: a signal that reads one of these states, or is above or below a value."""
    signal: str
    state: list[str] | None = None
    above: float | None = None
    below: float | None = None

class Rule(Part):
    """An alarm or a warning: it is on while all its conditions hold at once."""
    id: str
    label: str
    severity: Literal["alarm", "warning", "info"] = "warning"
    why: str = ""  # what it means for the plant, in an operator's words
    conditions: list[Condition] = Field(min_length=1)
    minutes: float = 0  # shorter than this is not reported
    merge_minutes: float = 0  # two that are closer together than this are one
    context: list[str] = []  # the signals to look at before, during and after it
    words: str | None = None  # a pattern for the operator notes that are about it

class Gaps(Part):
    """Finds when the plant's control system was not recording, by a signal that is there whenever it is."""
    signal: str
    minutes: float = 20
    label: str = "No data recorded"
    severity: Literal["alarm", "warning", "info"] = "alarm"
    why: str = ""
    context: list[str] = []
    words: str | None = None

class Notes(Part):
    """Folders (relative to the profile) of text files with operator notes: '<date> <time> - <text>' lines."""
    folders: list[str] = []
    shutdowns: str | None = None  # a folder with one file per session of the control system: why it was stopped

class LabPlace(Part):
    model_config = ConfigDict(extra="forbid", frozen=True)  # frozen: it can be the key of a dict
    location: str
    number: int | None = None

class LabColumn(Part):
    parameter: str
    unit: str  # URI
    unit_name: str  # as people write it: 'mg/L'
    quantity_kind: str  # URI
    substance: str | None = None  # URI

class Multiplexer(Part):
    """An analyzer that takes turns between places: `signal` is the reading, and each valve says whose it is."""
    signal: str
    parameter: str
    valves: dict[str, str]  # signal of a valve -> the location it lets through while ON
    since: str  # the valves mean this from here on (they have meant something else before)
    flush_minutes: float = 0  # how long after a switch the line still holds water of the place before

class Lab(Part):
    """How a workbook of lab results is read, and how a sensor is judged against it."""
    source_id: str
    uri: str  # how the identifier of a lab stream begins
    time: str
    place: str
    places: dict[str, LabPlace]
    skip: list[str] = []  # codes of samples that are not of a place in normal operation
    columns: dict[str, LabColumn]
    tolerance_percent: float = 5
    window_minutes: float = 30  # a sensor is averaged over this long before and after a sample

class FilterUnit(Part):
    """One filter: the signals with its state, its flow, and how far the valve that controls the flow is open."""
    label: str
    state: str
    flow: str
    valve: str | None = None

class FilterWater(Part):
    """Something that is measured before and after the filters."""
    label: str
    before: str
    after: str

class Filters(Part):
    """Filters that run until they are backwashed, and how to tell when that is."""
    label: str = "Filter runs"  # the name of their page
    backwash: list[str]  # the states of a backwash, from its first step to its last
    washed: list[str] = []  # of these, the ones in which water goes through: without one it was broken off
    run: list[str] = []  # the states of normal use; the page says how long a filter was in any other between two backwashes
    min_flow: float = 0  # less is a flow meter at rest
    clogged_percent: float = 10  # a run that lost more permeability than this is marked
    area: float | None = None  # of one filter; with it the page shows the flow for each unit of area
    area_unit: str = "ft²"
    units: list[FilterUnit]
    water: list[FilterWater] = []

class ConfigurationUnit(Condition):
    """One of the units of a part; it is in use while the condition holds."""
    label: str = ""

class ConfigurationPart(Part):
    """A part of the plant that can be in use or not: its units or, for one that runs at a level, the signal of that
    level (0 is off)."""
    label: str
    units: list[ConfigurationUnit] = []
    level: str | None = None
    take_turns: bool = False  # units that rest in turns: only how many are in use is a matter of configuration

class Configuration(Part):
    """How the plant is run: the parts in use, and the settings of its control system."""
    parts: list[ConfigurationPart] = []
    settings: list[str] = []  # patterns of the signals that are settings
    leave_out: list[str] = []  # of these, the ones a controller moves by itself
    settle_hours: float = 2  # a part that stops or runs for a shorter time was not reconfigured

class OverviewPart(Part):
    """A part of the plant on the overview: the signals that say what it is doing and what it measures."""
    label: str
    states: list[str] = []
    values: list[str] = []

class Site(Part):
    name: str = ""
    # The time zone times are shown in; None for the zone of the browser. 'UTC' shows a time as it is stored, which
    # is right for a control system that writes its own clock without a zone.
    timezone: str | None = None
    clock: str = ""  # what to call that clock on the page
    name_predicate: str | None = None  # where the model keeps the name a signal has in the control system
    number: str | None = None  # a pattern whose first group that matches is the number of a unit (BAF 1, 2, ...)
    hide: list[str] = []  # patterns of signals the page's picker leaves out
    locations: list[Location] = []
    parameters: list[Parameter] = []
    signals: dict[str, Signal] = {}
    views: list[View] = []
    opening: Opening | None = None
    overview: list[OverviewPart] = []
    rules: list[Rule] = []
    gaps: Gaps | None = None
    notes: Notes = Notes()
    lab: Lab | None = None
    multiplexers: list[Multiplexer] = []
    filters: Filters | None = None
    configuration: Configuration | None = None
    _folder: Path = PrivateAttr(default=Path("."))

    def path(self, relative: str) -> Path:
        """A path in the profile, which counts from the profile's own folder."""
        return (self._folder / relative).resolve()

EMPTY = Site()

def load_site(path: str | Path) -> Site:
    path = Path(path)
    try:
        site = Site.model_validate(tomllib.loads(path.read_text(encoding="utf-8")))
    except OSError as error:
        raise SiteError(f"Cannot read the site profile {path}: {error}") from error
    except ValueError as error:  # not TOML, or not a profile
        raise SiteError(f"The site profile {path} cannot be used: {error}") from error
    site._folder = path.resolve().parent
    known = {location.id for location in site.locations}
    used = {signal.location for signal in site.signals.values() if signal.location}
    used |= {place.location for place in (site.lab.places.values() if site.lab else [])}
    if used - known:
        raise SiteError(f"The site profile {path} uses locations it does not define: {', '.join(sorted(used - known))}")
    return site

# ---------- names ----------

UNIT = re.compile(r"\s*\(([^()]*)\)\s*$")  # the unit a control system writes after a name: 'BAF-C1 Flow (GPM)'

def signal_names(acq: Any, site: Site) -> dict[str, list[str]]:
    """The names each stream has in the control system, by point ('ns1:feed-pump-out-pressure-psi' -> ['UF-Feed
    Pressure (psi)']), from where the profile says the model keeps them. A signal that was renamed over the years
    has several: one the profile speaks of comes first. {} for a plant whose model has no such names."""
    if site.name_predicate is None:
        return {}
    rows = acq.client.sparql_query(f"SELECT ?point ?name WHERE {{ ?point <{site.name_predicate}> ?name }}")["rows"]
    names: dict[str, list[str]] = {}
    for point, name in rows:
        names.setdefault(acq.client.compact_uri(point), []).append(name)
    return {point: sorted(found, key=lambda name: (name not in site.signals, _first(site.locations, name) is None, name))
            for point, found in names.items()}

def _first(items: list, name: str) -> str | None:
    return next((item.id for item in items if any(re.search(pattern, name) for pattern in item.match)), None)

def _in_words(label: str) -> str:
    """A label as it reads inside a name: 'Dissolved oxygen' -> 'dissolved oxygen', but 'TOC' and 'pH' stay."""
    return label if any(letter.isupper() for letter in label[1:].split(" ")[0]) else label[:1].lower() + label[1:]

def unit_number(site: Site, name: str) -> int | None:
    found = re.search(site.number, name) if site.number else None
    return next((int(group) for group in found.groups() if group), None) if found else None

def full_label(site: Site, location: str | None, number: int | None, parameter: str | None) -> str | None:
    """'BAF 1 flow' for a place, the number of its unit and a parameter; None when either is not known."""
    place = next((item.label for item in site.locations if item.id == location), None)
    what = next((item.label for item in site.parameters if item.id == parameter), None)
    if place is None or what is None:
        return None
    return " ".join([place, *([str(number)] if number is not None else []), _in_words(what)])

def detail_label(site: Site, location: str | None, number: int | None, name: str) -> str | None:
    """The name of one valve or pump, from its name in the control system without the codes in it: 'BAF-C1 Air
    Scour Valve State' -> 'BAF 1 air scour valve'."""
    place = next((item for item in site.locations if item.id == location), None)
    if place is None:
        return None
    rest = UNIT.sub("", name)
    for pattern in [*place.match, *([site.number] if site.number else [])]:
        rest = re.sub(pattern, " ", rest, count=1)
    rest = re.sub(r"^C?#?\d\b|\bState$", " ", rest.strip(" -")).strip(" -")
    rest = re.sub(r"\b[A-Z][a-z]+\b", lambda word: word[0].lower(), rest)  # 'Air Scour' in small letters; 'BW' stays
    label = " ".join([place.label if place.short is None else place.short, *([str(number)] if number is not None else []), rest]).strip()
    return label[:1].upper() + label[1:]

def lab_points(site: Site) -> dict[str, tuple[str, int | None, str]]:
    """What each lab stream is, by the end of its identifier: (location, number of the unit, parameter)."""
    if site.lab is None:
        return {}
    return {lab_name(place, column.parameter): (place.location, place.number, column.parameter)
            for place in site.lab.places.values() for column in site.lab.columns.values()}

def lab_name(place: LabPlace, parameter: str) -> str:
    return "-".join([place.location, *([str(place.number)] if place.number is not None else []), parameter])

def named(acq: Any, site: Site, streams: list[dict]) -> list[dict]:
    """The streams of /streams with what the profile adds: a label operators know, the place and the parameter to
    pick them by, and the name and the unit of the control system. The label of the model stays in model_label."""
    names = signal_names(acq, site)
    lab = lab_points(site)
    lab_units = {column.parameter: column.unit_name for column in site.lab.columns.values()} if site.lab else {}
    out = []
    for stream in streams:
        aliases = names.get(stream["point"], [])
        name = aliases[0] if aliases else stream["label"] or stream["point"]
        found = UNIT.search(name)
        unit = found[1] if found else None
        override = site.signals.get(name, Signal())
        is_lab = site.lab is not None and stream["data_source"] == "Lab"
        if is_lab:
            location, number, parameter = lab.get(re.split(r"lab-", stream["point"], maxsplit=1)[-1], (None, None, None))
            label = full_label(site, location, number, parameter)
            label = f"{label} (lab)" if label else stream["label"]
        elif site.locations:
            location = override.location or _first(site.locations, name)
            parameter = override.parameter or _first(site.parameters, name)
            number = unit_number(site, name)
            single = any(item.id == parameter and item.detail for item in site.parameters)
            label = (override.label or (detail_label(site, location, number, name) if single else full_label(site, location, number, parameter))
                     or UNIT.sub("", name))
        else:
            (location, parameter), number, label = fallback(stream), None, stream["label"]
        out.append({**stream, "label": label, "model_label": stream["label"], "signal": aliases[0] if aliases else name if site.name_predicate and not is_lab and not stream["described"] else None,
                    "aliases": aliases,
                    "unit_name": lab_units.get(parameter) if is_lab else unit, "location": location, "number": number,
                    "parameter": parameter, "lab": is_lab,
                    "hidden": not is_lab and any(re.search(pattern, name) for pattern in site.hide)})
    # Two streams must not read the same: those that would, keep their name in the control system behind the label
    # (one the picker leaves out always does, so it never takes a label from one that is offered)
    seen = Counter(stream["label"] for stream in out if not stream["hidden"])
    for stream in out:
        name = UNIT.sub("", stream["signal"] or stream["model_label"] or "")
        if stream["label"] != name and name and seen[stream["label"]] > (0 if stream["hidden"] else 1):
            stream["label"] = f"{stream['label']} [{name}]"
    return sorted(out, key=lambda stream: (stream["label"] or stream["point"]).lower())

# ---------- a plant with no profile ----------

def _local(term: str) -> str:
    return re.split(r"[:/#]", term)[-1]

def _spaced(term: str) -> str:
    words = re.sub(r"([a-z])([A-Z])", r"\1 \2", _local(term).split("-")[-1]).lower()
    return words[:1].upper() + words[1:]

def fallback(stream: dict) -> tuple[str | None, str | None]:
    """The place and the parameter of a stream by the plant model alone: its (last) process and its substance or
    quantity kind."""
    place = stream["processes"][-1] if stream.get("processes") else None
    return place, stream.get("substance") or stream.get("quantity_kind")

def choices(site: Site, streams: list[dict]) -> dict:
    """The places and the parameters to pick streams by: the profile's or, without one, those the streams have (the
    places in the order of the flow)."""
    if site.locations:
        return {"locations": [{"id": item.id, "label": item.label} for item in site.locations],
                "parameters": [item.model_dump(include={"id", "label", "group", "detail"}) for item in site.parameters]}
    places: dict[str, float] = {}
    for stream in streams:
        if stream.get("location"):
            at = stream["flow_position"] if stream["flow_position"] is not None else float("inf")
            places[stream["location"]] = min(at, places.get(stream["location"], float("inf")))
    kinds = sorted({stream["parameter"] for stream in streams if stream.get("parameter")}, key=_spaced)
    return {"locations": [{"id": place, "label": _spaced(place)} for place in sorted(places, key=lambda place: (places[place], place))],
            "parameters": [{"id": kind, "label": _spaced(kind), "group": "Measurements", "detail": False} for kind in kinds]}

def view_points(view: View, streams: list[dict]) -> list[str]:
    """The points of a ready-made selection, as the page picks them (pointsOf in picker.ts)."""
    return [stream["point"] for stream in streams
            if not stream["hidden"] and stream["location"] is not None and stream["parameter"] is not None
            and any(stream["parameter"] == pick.parameter and (not pick.locations or stream["location"] in pick.locations) for pick in view.pick)]

class Signals:
    """Finds the streams a profile names: by the name in the control system or by point."""

    def __init__(self, acq: Any, site: Site, streams: list[dict]):
        self._acq = acq
        self.by_name = {name: stream for stream in streams for name in stream.get("aliases", [])}
        self.by_name |= {stream["point"]: stream for stream in streams}
        self.by_name |= {stream["model_label"]: stream for stream in streams
                         if stream.get("model_label") and stream["model_label"] not in self.by_name}

    def get(self, name: str) -> dict | None:
        return self.by_name.get(name)

    def uri(self, name: str) -> str | None:
        stream = self.get(name)
        try:
            return self._acq.client.node_uri(stream["point"]) if stream else None
        except ValueError:  # a sample stream, which Acquirium does not know
            return None
