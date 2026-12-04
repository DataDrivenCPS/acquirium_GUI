# Backend

A FastAPI server that owns one Acquirium instance and serves the data the operator page shows. On
startup it picks a config, starts Acquirium (`acquirium.init()`, which launches a separate Acquirium
server process and waits until it answers), and stops it again on shutdown.

Normally started with `npm run dev` from `frontend/` (see the [root README](../README.md)). To run
it alone, from this folder:

```bash
uv run python -m acquirium_gui --port 8000
```

When it is installed from the wheel, the same launcher is the `acquirium-gui` command. Either way it
serves the API under `/api` and, when the built page exists in `acquirium_gui/web/` (`npm run build` in
`frontend/` writes it there, and the wheel carries it), the page at `/`. Without a build it serves the API
only and logs a warning. Run `acquirium-gui --help` (or `uv run python -m acquirium_gui --help`) to see every
flag.

## Config

To use an Acquirium server that is already running, pass `--address` (for example
`http://127.0.0.1:8765`). The backend attaches to it, ignores any config, and never stops it on
shutdown. `/runtime-info` reports `"mode": "attached"`. Otherwise the backend starts its own server
(`"mode": "managed"`) and stops it on shutdown, choosing the config like this:

1. `--config`, if given: a path to an Acquirium TOML, absolute or relative to the working directory.
2. Otherwise `acquirium.toml` in the working directory, if it exists.
3. Otherwise Acquirium's built-in defaults (127.0.0.1 on a random port, data in `.acquirium/` in the working directory).

The working directory is `backend/` when started with npm or `uv run` from here, and wherever you run
`acquirium-gui` from when it is installed.

`acquirium_gui/config.py` only checks that the file exists, ends in `.toml` and parses; Acquirium reads its
contents. Don't set Acquirium's `[server] port` to the port this server listens on (8008 by default, or whatever `--port` sets, such as 8000 in the commands above).

The old `ACQUIRIUM_GUI_CONFIG` and `ACQUIRIUM_GUI_ADDRESS` environment variables are no longer read.

## Routes

Paths are shown without the `/api` prefix the launcher adds (`GET /api/streams`, and so on).

| Route | Returns |
| --- | --- |
| `GET /` | a description, so you can see the server is up |
| `GET /server-health` | Acquirium's own health check |
| `GET /embedding-status` | state of Acquirium's text-matching indexes |
| `GET /graph-status` | graph data version and whether the query cache has caught up |
| `GET /runtime-info` | the config file in use and Acquirium's address |
| `GET /streams` | every stream with its newest reading; `source: "sample"` rows while there are none |
| `GET /drivers` | the drivers Acquirium runs; sample rows while it runs none |
| `GET /query/attributes` | attributes query steps can filter on |
| `POST /query/python` | query builder steps as a Python script (400 when there are no steps) |
| `POST /query/resolve` | the one node a text names, or a 400 with the closest candidates |
| `POST /query/run` | query builder steps run on Acquirium; a sample table if nothing matches and there are no streams. A rejected query is a 400 with `detail`, `candidates` and `text` |
| `POST /query/streams` | the streams picked in the streams window, as `{points, options}`: their metadata, or with the readings view their readings, shaped like `/query/run`. An empty selection or a point that is not a stream is a 400; a sample table while Acquirium has no streams (metadata view only) |
| `POST /graph` | the equipment the query builder steps match, as `{source, nodes, edges}`: a node (`id`, `label`, `class`) for each matched piece of equipment, and an edge for each `connectedTo` link between two matched ones. Measurement nodes are left out, and an empty graph comes back when nothing matches. A rejected query is a 400, as for `/query/run` |

The query routes delegate to the [`query_builder`](acquirium_gui/query_builder/) package inside `acquirium_gui/`.

## Layout

```
acquirium_gui/server.py        app, lifespan (config + Acquirium start/stop) and the routes above, kept thin
acquirium_gui/config.py        load_config(path) -> {"path": Path}; raises ConfigError
acquirium_gui/streams.py       live_streams(acq), has_streams(acq)
acquirium_gui/graph.py         matched_graph(acq, spec): nodes and connectedTo edges for what a query matches
acquirium_gui/drivers.py       live_drivers(address): Acquirium's GET /drivers/list (its Python client has no call for it)
acquirium_gui/sample_data.py   sample rows and live_or_sample()
acquirium_gui/acquirium_columns.py   with_point_id(table): Acquirium 0.4.1 names the stream identifier property_id, this app point_id
tests/               see tests/README.md
```

## Tests

See [tests/README.md](tests/README.md). Short version, from this folder:

```bash
uv run --extra dev python -m pytest -m fast   # unit tests, about a second
uv run --extra dev python -m pytest -m slow   # start real Acquirium servers, 30–90 s
```
