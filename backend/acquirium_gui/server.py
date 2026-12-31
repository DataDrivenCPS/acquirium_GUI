import logging
import threading
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo
from fastapi import FastAPI, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AwareDatetime, BaseModel, Field, model_validator
import acquirium as acquirium_lib
from acquirium_gui.cache import Cache
from acquirium_gui.config import load_config
from acquirium_gui.configuration import configuration
from acquirium_gui.drivers import live_drivers
from acquirium_gui.events import event_context, find_events
from acquirium_gui.export import csv_rows
import acquirium_gui.settings as settings_store
from acquirium_gui.settings import SETTINGS_FILE, Settings
from acquirium_gui.lab import lab_check, lab_samples
from acquirium_gui.overview import EVENTS_BACK, newest_moment, plant_overview
from acquirium_gui.query_builder import QuerySpec, ResolveRequest, ResultOptions, query_attributes, resolve_text, run_query, run_streams, to_python
from acquirium_gui.runs import filter_runs
from acquirium_gui.sample_data import SAMPLE_DRIVERS, SAMPLE_QUERY_RESULT, SAMPLE_STREAMS, live_or_sample
from acquirium_gui.series import MAX_SERIES, RangeError, stream_series
from acquirium_gui.shared import with_shared
from acquirium_gui.site import EMPTY, Site, choices, load_site, named, view_points
from acquirium_gui.streams import has_streams, live_streams
from acquirium_gui.timeseries import AcquiriumError
from acquirium_gui.graph import matched_graph

logger = logging.getLogger(__name__)

# Used when no --config is given and this file exists; otherwise Acquirium's built-in defaults apply.
LOCAL_CONFIG_FILE = "acquirium.toml"

# What the command line (acquirium_gui/__main__.py) asks for.
# config: path to an Acquirium TOML, relative to the server's working directory (backend/) or absolute.
# address: an already running Acquirium server. When set, the GUI attaches to it instead of starting its own,
# and any config is ignored. The GUI never stops a server it did not start.
@dataclass(frozen=True)
class StartupOptions:
    address: str | None = None
    config: str | None = None
    site: str | None = None  # path to a site profile (see site.py); without one the page knows only the plant model

# Set by the launcher before the app starts; the lifespan reads it on startup
startup_options = StartupOptions()

# Reads the startup source from the options: (address, config_path). The address wins when both are set.
def resolve_startup(options: StartupOptions):
    if options.address:
        if options.config:
            logger.warning("--address is set, ignoring --config")
        return options.address, None
    config_path = options.config
    if not config_path and Path(LOCAL_CONFIG_FILE).is_file():
        config_path = LOCAL_CONFIG_FILE
    return None, config_path

# Where the user's settings are kept; tests point this at a temporary file
SETTINGS_PATH = SETTINGS_FILE

acq = None
config = None
attached = False
site: Site = EMPTY  # the site profile in use

# Held while settings are written and then put in force, so two requests at once cannot leave the file and the running settings disagreeing
_settings_lock = threading.Lock()

# Loads the saved settings into force (startup)
def load_settings():
    settings_store.use(settings_store.load(SETTINGS_PATH))

# Writes the settings in force to the file (shutdown, and after every change)
def save_settings():
    with _settings_lock:
        settings_store.save(settings_store.get(), SETTINGS_PATH)

@asynccontextmanager
async def lifespan(app: FastAPI):
    global acq, config, attached, site
    load_settings()
    site = load_site(startup_options.site) if startup_options.site else EMPTY  # first: a bad profile stops the start
    _catalog.clear()
    answers.clear()
    address, config_path = resolve_startup(startup_options)
    if address:
        config = None
        acq = acquirium_lib.init(address=address)
    else:
        config = load_config(config_path) if config_path else None
        acq = acquirium_lib.init(config=config['path'] if config else None)
    attached = bool(address)
    threading.Thread(target=prepare_opening, daemon=True).start()  # daemon: a slow answer must not hold up a stop
    try:
        yield
    finally:
        try:
            save_settings()
        except OSError:  # a failed write must not stop Acquirium from shutting down
            logging.exception("Could not save settings at shutdown")
        # Acquirium stops only a server it started, so an attached server keeps running
        acquirium_lib.shutdown()
        acq = None
        config = None
        attached = False

app = FastAPI(lifespan=lifespan)

# Code that isn't written yet raises NotImplementedError; report it as 501, not a crash
@app.exception_handler(NotImplementedError)
def not_implemented(request: Request, error: NotImplementedError):
    return JSONResponse(status_code=501, content={"detail": str(error)})

# A read that Acquirium refused or could not answer is not a crash of the GUI either: pass its reason on
@app.exception_handler(AcquiriumError)
def acquirium_failed(request: Request, error: AcquiriumError):
    logger.warning("%s: %s", request.url.path, error)
    return JSONResponse(status_code=502, content={"detail": str(error)})

# A description, so you can see the server is up
@app.get("/")
def root():
    return {"description": "Acquirium GUI Backend"}

# Acquirium's own health check
@app.get("/server-health")
def server_health():
    return acq.client.health()

# Reports the state of Acquirium's text-matching (embedding) indexes
@app.get("/embedding-status")
def embedding_status():
    return acq.client.embedding_status()

# Reports Acquirium's graph data version and whether its query cache has caught up
@app.get("/graph-status")
def graph_status():
    return acq.graph_status()

# Reports which config file was loaded (None means Acquirium's built-in defaults) and where Acquirium runs
@app.get("/runtime-info")
def runtime_info():
    return {
        "config": str(config['path'].resolve()) if config else None,
        "acquirium_address": acq.address,
        "mode": "attached" if attached else "managed",
    }

# What the Settings window shows: the values in force, the defaults to reset to, and each value's allowed range
def settings_payload():
    return {"values": settings_store.get().model_dump(), "defaults": settings_store.DEFAULTS.model_dump(), "limits": settings_store.limits()}

# The settings in force, their defaults and the range each accepts
@app.get("/settings")
def get_settings():
    return settings_payload()

# Saves new settings, then applies them to the next request, so they survive a restart; out-of-range values are a 422
@app.put("/settings")
def put_settings(new: Settings):
    with _settings_lock:
        settings_store.save(new, SETTINGS_PATH)  # first, so a failed write leaves the running settings as they were
        settings_store.use(new)
    return settings_payload()

# Puts every setting back to its default
@app.post("/settings/reset")
def reset_settings():
    with _settings_lock:
        settings_store.save(settings_store.DEFAULTS, SETTINGS_PATH)
        settings_store.use(settings_store.DEFAULTS)
    return settings_payload()

# Lists every stream with its newest reading; sample streams while Acquirium has none. ?readings=false leaves the
# readings out (every stream then has none) and answers much sooner: the page shows that list while it waits
@app.get("/streams")
def streams(readings: bool = True):
    streams = live_streams(acq, readings=readings)
    return live_or_sample("streams", streams if site is EMPTY else named(acq, site, streams), SAMPLE_STREAMS)

# The streams to plot (their point identifiers) and the window of time: a named range counted back from their
# newest reading (a key of series.RANGES; the last day when nothing is given), or a start and an end. The start
# and the end must say their time zone (AwareDatetime), since "midnight" alone is a different moment in each one.
class SeriesRequest(BaseModel):
    points: list[str] = Field(min_length=1, max_length=MAX_SERIES)
    range: Literal["day", "week", "month", "year"] | None = None
    start: AwareDatetime | None = None
    end: AwareDatetime | None = None
    spread: bool = False  # also the lowest and highest reading of each bucket, and lab results one by one

    # runs once the fields above have passed their own checks
    @model_validator(mode="after")
    def one_window(self):
        if (self.start is None) != (self.end is None):
            raise ValueError("start and end go together")
        if self.start is not None and self.range is not None:
            raise ValueError("give a range, or a start and an end, not both")
        return self

# The history of the chosen streams for the plot of the Streams page: one mean value per bucket of time, over a
# window that is the same for all of them (see series.py). A window that cannot be plotted is a 400 with the
# reason, and an Acquirium too old to bucket readings is a 501.
@app.post("/streams/series")
def streams_series(request: SeriesRequest):
    try:
        if request.start is None:  # counted back from the newest reading, which moves
            return plotted(request)
        return answered(f"series {request.spread} {request.points}", request, lambda: plotted(request))
    except RangeError as error:
        return rejected(error)

def plotted(request: SeriesRequest):
    window = (request.start, request.end) if request.start is not None else None
    answer = stream_series(acq, request.points, request.range or "day", window, **({"spread": True} if request.spread else {}))
    if request.spread and site.multiplexers:
        answer = with_shared(acq, site, catalog(), answer)
    if request.spread and site.lab is not None:
        lab = [stream["point"] for stream in catalog() if stream["lab"] and stream["point"] in request.points]
        samples = lab_samples(acq, lab, datetime.fromisoformat(answer["start"]), datetime.fromisoformat(answer["end"])) if lab else {}
        for line in answer["series"]:
            line["samples"] = samples.get(line["point"])
    return answer

# ---------- the Plant trends page ----------

# The list of streams without readings, as named() gives it, kept for a minute: every request of the Plant trends
# page needs it to know what a stream is, and the plant model rarely changes
CATALOG_SECONDS = 60
_catalog: dict = {}

def catalog() -> list[dict]:
    if not _catalog or time.monotonic() - _catalog["at"] > CATALOG_SECONDS:
        _catalog.update(at=time.monotonic(), streams=named(acq, site, live_streams(acq, readings=False)))
    return _catalog["streams"]

# The answers of the questions that take Acquirium seconds: what happened, and the sensors against the lab
answers = Cache()

# An answer about days that are over is kept for hours, since hardly any reading of them still arrives; one about today for a minute
def answered(question: str, window: "Window | SeriesRequest", work_out):
    over = datetime.now(timezone.utc) - window.end > timedelta(days=2)
    return answers.get((question, window.start, window.end), work_out, seconds=6 * 3600 if over else 60)

# Works out what the pages show when they are first opened, so that the first visitor does not wait for it
def prepare_opening():
    if site.opening is None or site.timezone is None:  # without a zone it is the browser that knows when the opening is
        return
    try:
        start, end = (datetime.fromisoformat(edge).replace(tzinfo=ZoneInfo(site.timezone)) for edge in (site.opening.start, site.opening.end))
        window = Window(start=start, end=end)
        if site.overview:
            get_overview(Moment())
        events(window)
        if site.views:  # the first view is the one the plot opens with
            streams_series(SeriesRequest(points=sorted(view_points(site.views[0], catalog())), start=start, end=end, spread=True))
        if site.lab is not None:
            get_lab_check(window)
        if site.configuration is not None:
            get_configuration(window)
        if site.filters is not None:
            get_filter_runs(window)
    except Exception:  # the pages ask again, and show what is wrong
        logger.warning("Could not prepare the opening pages", exc_info=True)

# What the page needs to know about the plant before anything is picked: its name and clock, the places and the
# parameters to pick streams by, ready-made selections, and what the site profile makes possible
@app.get("/site")
def get_site():
    return {"name": site.name, "timezone": site.timezone, "clock": site.clock, **choices(site, catalog()),
            "views": [view.model_dump(by_alias=True) for view in site.views],
            "opening": {"from": site.opening.start, "to": site.opening.end} if site.opening else None,
            "events": bool(site.rules or site.gaps or site.notes.folders), "lab": site.lab is not None,
            "overview": bool(site.overview), "filters": site.filters.label if site.filters else None,
            "configuration": site.configuration is not None}

# The moment to show the plant at; the newest reading without one
class Moment(BaseModel):
    at: AwareDatetime | None = None

# The plant at one moment: what each part was doing and since when, what it measured, and which alarms were on
@app.post("/overview")
def get_overview(moment: Moment):
    # What the plant was like at a moment does not change, only which moment is the newest
    now = answers.get(("newest", moment.at), lambda: newest_moment(acq, site, catalog(), moment.at), seconds=20)
    if now is None:
        return {"at": None, "parts": [], "events": [], "days": EVENTS_BACK.days, "days_old": 0}
    plant = answers.get(("overview", now), lambda: plant_overview(acq, site, catalog(), now), seconds=6 * 3600)
    return {**plant, "days_old": max((datetime.now(timezone.utc) - now).days, 0)}

# A stretch of time, with its time zone
class Window(BaseModel):
    start: AwareDatetime
    end: AwareDatetime

    @model_validator(mode="after")
    def in_order(self):
        if not self.start < self.end:
            raise ValueError("start must be before end")
        return self

# What happened in a stretch of time: the alarms of the site profile, gaps in the recording, and operator notes
@app.post("/events")
def events(window: Window):
    return answered("events", window, lambda: find_events(acq, site, catalog(), window.start, window.end))

class ContextRequest(Window):
    rule: str

# What the signals that matter for an alarm read before, during and after it
@app.post("/events/context")
def events_context(request: ContextRequest):
    return {"signals": event_context(acq, site, catalog(), request.rule, request.start, request.end)}

# What was in use in a stretch of time, and every change of that or of a setting
@app.post("/configuration")
def get_configuration(window: Window):
    try:
        return answered("configuration", window, lambda: configuration(acq, site, catalog(), window.start, window.end))
    except ValueError as error:  # no [configuration] in the profile
        return rejected(error)

# How the filters did from one backwash to the next, for each run with a part in a stretch of time
@app.post("/filters/runs")
def get_filter_runs(window: Window):
    try:
        return answered("filters", window, lambda: filter_runs(acq, site, catalog(), window.start, window.end))
    except ValueError as error:  # no [filters] in the profile
        return rejected(error)

# Every lab result in a stretch of time beside what the sensor of the same place read then
@app.post("/lab/check")
def get_lab_check(window: Window):
    try:
        return answered("lab", window, lambda: lab_check(acq, site, catalog(), window.start, window.end))
    except ValueError as error:  # no [lab] in the profile
        return rejected(error)

# The readings of the chosen streams as a CSV file. A GET, so that a plain link downloads it. every: the seconds of a
# bucket to write the mean of; every single reading without it.
@app.get("/streams/export")
def export_streams(start: AwareDatetime, end: AwareDatetime, point: list[str] = Query(min_length=1, max_length=MAX_SERIES),
                   every: int | None = Query(default=None, ge=1, le=86400)):
    if not start < end:
        return rejected(ValueError("start must be before end"))
    known = {stream["point"]: stream for stream in catalog()}
    unknown = [one for one in point if one not in known]
    if unknown:
        return rejected(ValueError(f"Not a stream: {', '.join(unknown)}"))
    name = f"{(site.name or 'acquirium').replace(' ', '-').lower()}_{start:%Y-%m-%d}_{end:%Y-%m-%d}.csv"
    if every:  # a bucket starts on a multiple of its size
        start = start.fromtimestamp(start.timestamp() // every * every, start.tzinfo)
    return StreamingResponse(csv_rows(acq, site, catalog(), [known[one] for one in point], start, end, every),
                             media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{name}"'})

# Lists the drivers Acquirium is running; sample drivers while it runs none
@app.get("/drivers")
def drivers():
    return live_or_sample("drivers", live_drivers(acq.address), SAMPLE_DRIVERS)

# Lists the attributes query builder steps can filter on
@app.get("/query/attributes")
def get_query_attributes():
    return query_attributes()

# Translates query builder steps into a Python script that runs the same query
@app.post("/query/python")
def query_python(spec: QuerySpec):
    try:
        return {"python": to_python(spec, acq.address)}
    except ValueError as error:  # no steps
        return rejected(error)

# A rejected query or text (Acquirium's ValueError: unknown alias, unresolvable text, ...) is a 400 with the
# message and, for text that did not match confidently, that text, where it was typed, and the closest candidates to pick from
def rejected(error: ValueError):
    return JSONResponse(status_code=400, content={
        "detail": str(error),
        "candidates": getattr(error, "candidates", []),
        "text": getattr(error, "text", None),
        "field": getattr(error, "field", None),
    })

# Matches typed text to one node, or reports the closest candidates; never runs a query
@app.post("/query/resolve")
def query_resolve(request: ResolveRequest):
    try:
        return resolve_text(acq, request.text, request.kind)
    except ValueError as error:
        return rejected(error)

# Runs query builder steps on Acquirium; a sample result when it matches nothing and Acquirium has no streams
@app.post("/query/run")
def query_run(spec: QuerySpec):
    try:
        result = run_query(acq, spec)
    except ValueError as error:
        return rejected(error)
    # Sample rows stand in only for the metadata table; an empty readings pull is shown as it is.
    # Fixes: an empty readings result was replaced by the sample rows, which have the metadata layout.
    if spec.options.view == "metadata" and not result["rows"] and not has_streams(acq):
        return {"source": "sample", **SAMPLE_QUERY_RESULT}
    return {"source": "live", **result}

# The streams picked in the streams window (their point identifiers) and how to shape the answer
class StreamsRequest(BaseModel):
    points: list[str]
    options: ResultOptions = ResultOptions()

# Metadata (or, for the readings view, readings) of the chosen streams; the sample table while Acquirium has no
# streams, because the streams window then lists sample streams that Acquirium does not know
@app.post("/query/streams")
def query_streams(request: StreamsRequest):
    try:
        result = run_streams(acq, request.points, request.options)
    except ValueError as error:
        if request.options.view == "metadata" and not has_streams(acq):
            return {"source": "sample", **SAMPLE_QUERY_RESULT}
        return rejected(error)
    return {"source": "live", **result}

# The graph of the equipment the query builder steps match, and the connections between them
@app.post("/graph")
def graph_for_steps(spec: QuerySpec):
    try:
        result = matched_graph(acq, spec)
    except ValueError as error:
        return rejected(error)
    return {"source": "live", **result}

# The built frontend: npm run build writes it into the package, and the wheel carries it, so serving it needs no Node
DEFAULT_DIST = Path(__file__).resolve().parent / "web"

# Wraps the API for production: the API under /api (the prefix the dev proxy strips) and the built frontend at /.
# The wrapper owns the lifespan because a mounted app does not run its own; it reuses the API's, so Acquirium
# starts and stops once. Without a built frontend only the API is served.
def create_web_app(dist: Path = DEFAULT_DIST):
    @asynccontextmanager
    async def web_lifespan(web: FastAPI):
        async with app.router.lifespan_context(app):
            yield

    web = FastAPI(lifespan=web_lifespan)
    web.mount("/api", app)
    if dist.is_dir():
        # html=True serves index.html at /
        web.mount("/", StaticFiles(directory=dist, html=True), name="frontend")
    else:
        logger.warning("No built frontend at %s; serving the API only. Run `npm run build` in frontend/ to create it.", dist)
    return web
