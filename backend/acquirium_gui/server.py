import logging
import threading
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AwareDatetime, BaseModel, Field, model_validator
import acquirium as acquirium_lib
from acquirium_gui.config import load_config
from acquirium_gui.drivers import live_drivers
import acquirium_gui.settings as settings_store
from acquirium_gui.settings import SETTINGS_FILE, Settings
from acquirium_gui.query_builder import QuerySpec, ResolveRequest, ResultOptions, query_attributes, resolve_text, run_query, run_streams, to_python
from acquirium_gui.sample_data import SAMPLE_DRIVERS, SAMPLE_QUERY_RESULT, SAMPLE_STREAMS, live_or_sample
from acquirium_gui.series import MAX_SERIES, RangeError, stream_series
from acquirium_gui.streams import has_streams, live_streams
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
    global acq, config, attached
    load_settings()
    address, config_path = resolve_startup(startup_options)
    if address:
        config = None
        acq = acquirium_lib.init(address=address)
    else:
        config = load_config(config_path) if config_path else None
        acq = acquirium_lib.init(config=config['path'] if config else None)
    attached = bool(address)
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
    return live_or_sample("streams", live_streams(acq, readings=readings), SAMPLE_STREAMS)

# The streams to plot (their point identifiers) and the window of time: a named range counted back from their
# newest reading (a key of series.RANGES; the last day when nothing is given), or a start and an end. The start
# and the end must say their time zone (AwareDatetime), since "midnight" alone is a different moment in each one.
class SeriesRequest(BaseModel):
    points: list[str] = Field(min_length=1, max_length=MAX_SERIES)
    range: Literal["day", "week", "month", "year"] | None = None
    start: AwareDatetime | None = None
    end: AwareDatetime | None = None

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
    window = (request.start, request.end) if request.start is not None else None
    try:
        return stream_series(acq, request.points, request.range or "day", window)
    except RangeError as error:
        return rejected(error)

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
