# Backend

A FastAPI server that owns one Acquirium instance and serves the data the page shows. On startup it starts
Acquirium (`acquirium.init()` launches a separate Acquirium server process and waits until it answers) or
attaches to a running one, and on shutdown it stops the one it started.

## Run

Normally `npm run dev` in `frontend/` starts it (see the [root README](../README.md)). To run it alone, from this
folder:

```bash
uv run python -m acquirium_gui --port 8000    # 8000 is the port the Vite dev server proxies /api to by default
```

Installed from the wheel, the same launcher is the `acquirium-gui` command (default port 8008). It serves the API
under `/api` and, when `acquirium_gui/web/` holds a built page (`npm run build` writes it), the page at `/`. Without
a build it serves the API only and logs a warning. `--help` lists every flag.

## Config

`--address URL` attaches to an Acquirium server that is already running: any config is ignored, the server is never
stopped, and `/runtime-info` reports `"mode": "attached"`. Otherwise the backend starts its own server
(`"mode": "managed"`) with the first of:

1. `--config PATH`: an Acquirium TOML, absolute or relative to the working directory.
2. `acquirium.toml` in the working directory.
3. Acquirium's built-in defaults: 127.0.0.1 on a random port, data in `.acquirium/` in the working directory.

The working directory is `backend/` under npm or `uv run`, and wherever you run `acquirium-gui` when installed.

- `config.py` only checks that the file exists, ends in `.toml` and parses; Acquirium reads its contents.
- Don't set Acquirium's `[server] port` to the port this server listens on. Under `npm run dev` that is 8000; when
  the Acquirium you attach to holds it, add `--port 8001` ([frontend README](../frontend/README.md#another-backend-port)).
- With `exact_only = false`, Acquirium's first start builds text-matching indexes, which can take up to 15 minutes.
- To see live data without a plant, give Acquirium its built-in system-metrics driver:

  ```toml
  [[drivers]]
  spec = "acquirium.Drivers.BuiltInDrivers.system_metrics:SystemMetricsDriver"
  interval = 2
  ```

The `ACQUIRIUM_GUI_CONFIG` and `ACQUIRIUM_GUI_ADDRESS` environment variables are no longer read; use the flags.

## Site profile

`--site PATH` gives the backend a TOML file about one plant (`sites/example.toml` shows the form; `site.py` says what
each table means, and refuses a file with a typo). Everything about a plant that is not in Acquirium's model goes there,
not in the code:

| Table | What it is for |
| --- | --- |
| `name`, `timezone`, `clock` | the plant's name, and the clock the page shows times on. `"UTC"` shows a time as it is stored, for a control system that writes its own clock without a zone |
| `locations`, `parameters` | the places (in the order of the water) and quantities to pick streams by, each with patterns of the signal names that belong to it. A stream's label is made from the two |
| `signals` | labels and places the patterns do not get right |
| `hide` | signals the picker leaves out |
| `views`, `opening` | ready-made selections, and the stretch of time to open with |
| `overview` | the parts of the plant on the Plant overview page, each with the signals that say what it is doing and what it measures |
| `rules`, `gaps` | what counts as an event. A rule is a list of conditions (a state, or above/below a value) that must hold together |
| `notes` | folders of operator notes and shutdown reasons |
| `configuration` | how the plant can be run: its parts, each with the units that can be in use and the signal that says so (or the signal of its level), and which signals are settings. Gives the Configuration page and its row over the plot |
| `filters` | filters that run until they are backwashed: the signals of each (state, flow, valve), which states are a backwash, and what is measured before and after them. Gives the page of the filter runs, which `label` names. With the `area` of one filter it also shows the load |
| `multiplexers` | analyzers that take turns between places: the signal, which place each valve lets through, since when the valves mean that, and `flush_minutes`, how long after a switch the line still holds water of the place before. The page then has a line per place, made from the readings of its turns, in the plot, the lab check and the CSV |
| `lab` | how a workbook of lab results is read, and the tolerance for a sensor |

Without a profile `/streams` is unchanged, and the places and parameters come from the plant model.

### Lab results

```bash
uv run python -m acquirium_gui.lab results.xlsx --site sites/plant.toml --address http://127.0.0.1:8000 --dry-run
```

stores a workbook in Acquirium, one stream per place and parameter with the data source `Lab` (without `--dry-run`, which
only says what it would store). A sheet may hold several tables with their columns in different orders: each heading row
starts a new one. A result such as `<0.20` is stored as that text and drawn as a hollow diamond at 0.2.

## Settings

The Settings window's values (text matching thresholds, maximum result rows, the page's refresh rate) live in `settings.py` and are saved to
`backend/settings.json` (gitignored) on every change and at shutdown. An unreadable file is moved to
`settings.json.bak` and the defaults are used. To add a setting: add a field to the pydantic model in `settings.py`
(its `ge`/`le` bounds become the range the page shows), then add it to the `Settings` type in
`frontend/src/api/types.ts` and describe it in `frontend/src/components/settings/fields.ts`.

## Routes

Paths are shown without the `/api` prefix (`GET /api/streams`, and so on). Each route is a thin wrapper over a module.

| Route | Returns |
| --- | --- |
| `GET /` | a description, so you can see the server is up |
| `GET /server-health` | Acquirium's own health check |
| `GET /embedding-status` | the state of Acquirium's text-matching indexes |
| `GET /graph-status` | the graph data version, and whether the query cache has caught up |
| `GET /runtime-info` | the config in use, Acquirium's address, and `mode` (`managed` or `attached`) |
| `GET /settings` | the settings' values, defaults and allowed ranges |
| `PUT /settings` | saves new settings and applies them to the next request (422 when out of range) |
| `POST /settings/reset` | puts every setting back to its default |
| `GET /streams` | every stream with its newest reading, the class of its property and where it sits (host, host type, processes, position along the flow). `?readings=false` skips the readings, the slow part on a large plant, and answers with none for every stream |
| `POST /overview` | the plant at one moment (`{at}`, or the newest reading without it): the parts the site profile names with their states, since when, their values and the day before them, and the events of the week before |
| `POST /streams/series` | the history of chosen streams for the plot: one mean value per bucket of time and, for text readings, the states and the share of each bucket spent in each, over one window for all of them. The window is a named range that ends at their newest reading (`{points, range}`, range `day`, `week`, `month` or `year`) or a start and an end with their time zone (`{points, start, end}`); the bucket size is picked to cut it into about 300 buckets. A 400 with the reason for a window that cannot be plotted, a 501 when Acquirium cannot reduce readings (0.4.1 and older), a 502 with the reason when it refuses. With `spread: true` also the lowest and highest reading of each bucket, lab results one by one, and for a place measured by a shared analyzer the readings of its turns (`shared` on its line says of which analyzer and since when) |
| `GET /streams/export` | the readings of chosen streams as a CSV file (`?point=&point=&start=&end=`, and `every=` seconds for means), written as it is read |
| `GET /site` | the plant's name and clock, the places and parameters to pick by, and the ready-made views |
| `POST /events` | what happened between `start` and `end`: when a rule was on, when nothing was recorded, and the operator notes |
| `POST /configuration` | how the plant was run between `start` and `end`: when each unit was in use, when nothing was recorded, and every change of what was in use or of a setting (before and after), with the operator notes from around it |
| `POST /filters/runs` | the runs of each filter, from one backwash to the next, that have a part between `start` and `end`: hours in use, volume, flow and valve opening at the beginning and the end, the permeability lost (the flow for each percent the valve is open), a curve by the hours since the backwash, and what went in and came out by lab and sensor |
| `POST /events/context` | what the signals that matter for a `rule` read before, during and after an event |
| `POST /lab/check` | every lab result between `start` and `end` beside what the sensor of the same place read, and how far off it was |
| `GET /drivers` | the drivers Acquirium runs |
| `GET /query/attributes` | the attributes query steps can filter on |
| `POST /query/python` | the steps as a Python script |
| `POST /query/resolve` | the one node a text names, or the closest candidates |
| `POST /query/run` | the steps run on Acquirium: the metadata table, or readings when `options.view` is `readings` |
| `POST /query/streams` | the same for streams picked in the Streams window (`{points, options}`) |
| `POST /graph` | the equipment the steps match (`nodes`) and the `connectedTo` links between them (`edges`); measurement nodes are left out |

Data routes answer with `source: "live"`, or `source: "sample"` with made-up rows (`sample_data.py`) while Acquirium
has no data of its own: `/streams` and `/drivers` when there are none, and the metadata view of `/query/run` and
`/query/streams` while Acquirium has no streams. An empty readings result is never replaced.

Errors:

- A malformed request is a 422 (FastAPI validation).
- A rejected query or text is a 400 with `detail`, and for text that did not match confidently also `candidates`,
  `text` and `field`, which the page turns into a pick list (`rejected()` in `server.py`). Raise `ValueError`
  (or `ResolutionError`) to get one.
- `NotImplementedError` is a 501.

## Conventions

- Routes stay thin, use kebab-case paths, and have a one-line `#` comment above them saying what they return.
- A bug fix carries a `# Fixes: <what went wrong>` comment where the fix is, and a test that would have caught it.
- Tests come first; see [tests/README.md](tests/README.md#writing-a-test).

## Layout

```
acquirium_gui/
  __main__.py        the launcher: flags -> server.startup_options, then uvicorn
  server.py          app, lifespan (settings + Acquirium start/stop), the routes above, create_web_app() for /api + page
  config.py          load_config(path): validates a TOML path; raises ConfigError
  settings.py        the Settings model, load/save of settings.json, get()/use() for the values in force
  streams.py         live_streams(acq), has_streams(acq)
  flow.py            read_flow(acq): which unit feeds which, each unit's distance from the inlet, the process a place comes after
  series.py          stream_series(acq, points, span, window): what the plot shows, bucketed means per stream and the states of its text readings. bucket_size(length) picks the buckets
  timeseries.py      read_many(address, uris, ...): Acquirium's POST /timeseries with `reduce`, for buckets, for changes only, or for readings as they are; every read over time goes through it
  site.py            the site profile: load_site(path), named(acq, site, streams) gives streams their operator labels, places and parameters
  events.py          find_events(...): rules -> spans of time -> events with their notes; event_context(...)
  notes.py           read_notes(site), shutdown_reasons(site): the operators' text files
  overview.py        plant_overview(...): the plant at one moment
  shared.py          an analyzer that takes turns between places -> a line for each place
  configuration.py   configuration(...): what was in use, and what was changed
  runs.py            filter_runs(...): how filters did from one backwash to the next
  cache.py           Cache: keeps the answers of slow questions for a while
  lab.py             import of lab workbooks (python -m acquirium_gui.lab), lab_samples(...) for the plot, lab_check(...)
  export.py          csv_rows(...): the CSV file, piece by piece
  drivers.py         live_drivers(address): Acquirium's GET /drivers/list (its Python client has no call for it)
  graph.py           matched_graph(acq, spec): nodes and connectedTo edges for what a query matches
  sample_data.py     sample rows and live_or_sample()
  query_builder/     builder steps -> Acquirium query, readings and result shaping (see its README)
  web/               the built page (generated by npm run build, gitignored)
sites/               site profiles
tests/               see tests/README.md
```

## Tests

From this folder (details in [tests/README.md](tests/README.md)):

```bash
uv run --extra dev python -m pytest -m fast   # unit tests, about a second
uv run --extra dev python -m pytest -m slow   # start real Acquirium servers, 30–90 s
```
