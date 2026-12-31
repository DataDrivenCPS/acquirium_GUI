# Acquirium GUI

A web graphical interface for building [Acquirium](https://github.com/DataDrivenCPS/acquirium) queries:
* A **query builder** window that supports adding entities, filtering on entity and measurement conditions, relating other entities through predicates, and outputting entity measurements vs. metadata
* A query **builder graph** that visualizes each query step created in the query builder window
* A **query results** window that displays query metadata and time-series measurements, with aggregation and export options
* A query **Python** window that allows a user experienced with the language to reproduce queries in their own environment

User guides are in the app's **Documentation** tab and the [Wiki](https://github.com/DataDrivenCPS/acquirium_GUI/wiki).

## Prerequisites

- [Python](https://www.python.org/downloads/) 3.12, 3.13, or 3.14
- To develop or build: [Node.js](https://nodejs.org) 20.19+ or 22.12+ and [uv](https://docs.astral.sh/uv/getting-started/installation/)

The backend installs [Acquirium](https://github.com/DataDrivenCPS/acquirium). It needs a version with `reduce` in `POST /timeseries`, which no release has yet, so `backend/pyproject.toml` takes it from a branch. The Acquirium server it connects to needs the same.

## Run a dev build

```bash
cd frontend
npm install
npm run dev
```

### With a site profile

A site profile tells the GUI about one plant what Acquirium's model does not say: the names operators use, what counts as an alarm, where their notes and lab results are. With one, the GUI opens on the **Plant trends** page. Start from a copy of [`backend/sites/example.toml`](backend/sites/example.toml).

```bash
npm run dev -- --address http://127.0.0.1:8000 --port 8001 --site sites/example.toml
```

## Build a release

```bash
cd frontend
npm run build:wheel                                           # writes backend/dist/acquirium_gui-[version]-py3-none-any.whl
```
