# Acquirium GUI

A web graphical interface for building [Acquirium](https://github.com/DataDrivenCPS/acquirium) queries:
* A query builder window that supports adding entities, filtering on entity and measurement conditions, relating other entities through predicates, and outputting entity measurements vs. metadata
* A query builder graph that visualizes each query step created in the query builder window
* A query results window that displays query metadata and time-series measurements, with aggregation and export options
* A query Python window that allows a user experienced with the language to reproduce queries in their own environment

See the [Wiki](https://github.com/DataDrivenCPS/acquirium_GUI/wiki) for more documentation.

## Run it without Node

The finished app is one Python package, `acquirium-gui`, that serves the page and its API from one
process. Running it needs only Python 3.12 or 3.13: no Node, no npm.

```bash
pip install acquirium_gui-0.1.0-py3-none-any.whl
acquirium-gui
```

Open <http://localhost:8000>. The first start takes about 20 s while it starts Acquirium. Press
**Ctrl+C** to stop it. `acquirium-gui --help` lists every flag; "Configuring Acquirium" below explains
them. Two things to know:

- It keeps Acquirium's data in a `.acquirium/` folder, and looks for `acquirium.toml`, in the folder you
  run it from. Run it from the same folder each time to keep your data.
- Nothing is published yet, so the wheel is a file you pass around. Build it as described next.

### Build the wheel

For maintainers; this is the only step that needs Node. Every npm command in this repository runs
from `frontend/`, not from the repository root or `backend/`.

```bash
cd frontend
npm install
npm run build:wheel
```

This builds the page into `backend/acquirium_gui/web/` (generated, not committed), then builds the
wheel from `backend/`. The result is `backend/dist/acquirium_gui-0.1.0-py3-none-any.whl`. A wheel
built without the page step would have no page in it, which is why `build:wheel` runs both.

## Prerequisites for development

- [Python 3.12](https://www.python.org/downloads/release/python-3120/)
- The Acquirium Python wheel will install all necessary libraries needed, including [Acquirium 0.4.1](https://github.com/DataDrivenCPS/acquirium)
