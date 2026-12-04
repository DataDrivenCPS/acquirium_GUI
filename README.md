# Acquirium GUI

A web interface for building and running [Acquirium](https://github.com/DataDrivenCPS/acquirium) queries without
writing code:

- **Query builder**: add entities, related entities and measurements, and filter on their attributes.
- **Graph**: the equipment a query matched and how it connects.
- **Query results**: the metadata a query matched, or its time-series readings, with aggregation and export.
- **Python**: the same query as a script you can copy into your own environment.
- **Streams** and **Drivers**: what Acquirium is recording, and what feeds it.

User guides are in the app's **Documentation** tab and the [Wiki](https://github.com/DataDrivenCPS/acquirium_GUI/wiki).

## Prerequisites

- [Python](https://www.python.org/downloads/) 3.12 or 3.13
- To develop or build: [Node.js](https://nodejs.org) 20.19+ or 22.12+ and [uv](https://docs.astral.sh/uv/getting-started/installation/)

The backend installs [Acquirium](https://github.com/DataDrivenCPS/acquirium) 0.4.1 or newer itself.

## Run from source

```bash
cd frontend
npm install     # once, and again when dependencies change; also sets up the Python environment
npm run dev     # backend on :8000, page on :5173
```

Open <http://localhost:5173>. The backend starts Acquirium before it answers (about 20 s the first time), so the
windows say "Waiting for the backend to start…" until then. Press Ctrl+C once to stop both.

## Install as a package

```bash
cd frontend
npm run build:wheel                                           # writes backend/dist/acquirium_gui-1.0.0-py3-none-any.whl
pip install ../backend/dist/acquirium_gui-1.0.0-py3-none-any.whl
acquirium-gui                                                 # serves the page and the API on http://127.0.0.1:8008
```

The wheel carries the built page, so the machine you install it on needs Python only.

## Point it at your data

By default the backend starts its own Acquirium with `acquirium.toml` from the working directory, or Acquirium's
built-in defaults when there is none. Flags change that (with `npm run dev`, put them after `--`):

| Flag | Effect |
| --- | --- |
| `--config PATH` | Start Acquirium with this TOML config. |
| `--address URL` | Attach to an Acquirium server that is already running (never stopped on exit). |
| `--host`, `--port` | Where the GUI listens (default `127.0.0.1:8008`). |

See [backend/README.md](backend/README.md#config) for details.

## Tests

```bash
cd frontend
npm test        # fast backend tests, then frontend tests
```

## Where to find what

| Folder | What it is | Docs |
| --- | --- | --- |
| [`frontend/`](frontend/) | React + TypeScript page, and the npm scripts that run everything | [frontend/README.md](frontend/README.md) |
| [`backend/`](backend/) | FastAPI server that owns one Acquirium instance | [backend/README.md](backend/README.md) |
| [`backend/acquirium_gui/query_builder/`](backend/acquirium_gui/query_builder/) | Turns builder steps into Acquirium queries | [README](backend/acquirium_gui/query_builder/README.md) |
| [`backend/tests/`](backend/tests/) | Backend tests and the WaterTAP test setup | [README](backend/tests/README.md) |
