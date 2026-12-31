# Frontend

The page: a React + TypeScript + Vite app. It calls the backend only through relative `/api/...` URLs, which
Vite's dev server proxies to the backend on `http://127.0.0.1:8000`, or on the port a `--port` flag names
(`vite.config.ts`).

This folder's `package.json` is also the project's launcher: `npm install` here sets up the Python environment too,
and `npm run dev` starts the backend with the page. Setup is in the [root README](../README.md).

## Scripts

Run them from this folder; there is no `package.json` anywhere else.

| Command | What it does |
| --- | --- |
| `npm install` | Installs packages, then runs `uv sync` for `../backend` |
| `npm run dev` | Backend on :8000 and the page on :5173; one Ctrl+C stops both. Flags after `--` go to the backend; `--port` also moves the page's proxy ([below](#another-backend-port)) |
| `npm run dev:web` / `npm run dev:api` | Only the page / only the backend |
| `npm start` | Builds the page, then serves it and the API from the backend alone on :8008 |
| `npm test` | Fast backend tests, then frontend tests (a backend failure skips the frontend) |
| `npm run test:frontend` / `test:backend` | One suite |
| `npm run test:watch` | Frontend tests, re-run on every save |
| `npm run build` | Type-checks the app and the tests (`tsc -b`), then builds the page into `../backend/acquirium_gui/web/` (gitignored) |
| `npm run build:wheel` | `npm run build`, then the installable wheel into `../backend/dist/` |
| `npm run lint` | oxlint |

### Another backend port

When something else holds port 8000 (an Acquirium server you attach to with `--address` often does), give the
backend another one:

```bash
npm run dev -- --address http://127.0.0.1:8000 --port 8001
```

The `dev` script hands the same flags to Vite after a `--`, which makes Vite ignore them, and `vite.config.ts`
reads `--port` from there, so the page's `/api` proxy follows the backend. The page stays on :5173. In two
terminals: `npm run dev:api -- --port 8001` and `npm run dev:web -- -- --port 8001` (the second `--` keeps the flag
from being Vite's own `--port`, which is the page's).

Windows notes:

- `npm run dev` starts Vite as `node node_modules/vite/bin/vite.js`, not through the `vite` batch file, which made
  Ctrl+C stop at "Terminate batch job (Y/N)?".
- `npm run dev -- <flags>` breaks a flag holding a `:` (an absolute `--config` path, an `--address` URL): concurrently
  escapes it as `\:` and `cmd.exe` keeps the backslash. Use a path relative to `backend/`, or run
  `npm run dev:api -- --config C:/data/acq.toml` and `npm run dev:web` in two terminals.

## Layout

```
src/
  App.tsx, App.css      header (menu button, title, Status and Settings buttons) over the sidebar and its tab panels:
                        the operator grid (Streams | Graph, Query builder | Python, Query results, Drivers), the pages about the plant, the
                        Streams page, the Dashboard and the docs. App keeps the dashboards and their plots:
                        the Streams page adds a plot to one, the Dashboard page shows them
  api/types.ts          shapes of the backend's JSON; keep in sync with backend/acquirium_gui/server.py
  api/http.ts           postJson / putJson: send JSON, throw ApiError with a readable message (and candidates)
  clock.ts              the clock times are shown on: this computer's zone, or the one the site profile names. App sets it;
                        chart.ts and format.ts use it, so write a time with them and not with Date
  format.ts             formatValue, formatTime, localName, unitName
  hooks/                usePolledJson (GET, and again after each answer once the Refresh Rate setting has passed, 1 minute
                        by default; components asking for the same URL share one poll; a null URL asks nothing),
                        useDebouncedPost (POST once edits pause for 300 ms; the answer says which body it is for, so a
                        caller can show an old answer as out of date; it can send again at the refresh rate, which
                        useRefreshMs gives), useWidth (an element's width in pixels, for
                        drawings)
  components/
    layout/             Window (titled, collapsible panel; flags sample data), DataTable, PolledBody, CollapseToggle
    streams/            Streams window and its filter; clicking rows picks streams (the picks live in App).
                        StreamsView is the Streams page: StreamFilters (a search bar and a group of toggle
                        buttons per facet; facets.ts lists the facets and counts their buttons; a facet reads one field of
                        the backend's stream, such as its process or the type of its equipment) beside the same
                        table (StreamsTable), with picks of its own. columns.tsx lists each table's columns: the
                        page shows a stream's equipment, processes and Measures group where the window shows its
                        source, identifier and quantity kind. measures.ts names the groups (TOC, pH); order.ts sorts
                        the streams along the flow, by the position the backend counts (flow.py there);
                        savedFilters.ts keeps named filters in the browser (localStorage). useStreams.ts gets the
                        list for both: at once without the newest values (/api/streams?readings=false), then with
                        them once the backend has read them, which takes many seconds on a large plant
    plot/               Plot window of the Streams page: a small chart (SeriesChart) per picked stream, stacked, over
                        one stretch of time (numbers as a line, text such as OFF/ON as a row of bars for each state, a bar solid where the stream is in the state for most of a bucket and pale where it is for less): a
                        named range (Day to Year, back from the newest reading) or what the
                        From and To boxes hold; a drag across a chart zooms into the stretch dragged over, Undo zoom and Reset zoom go back. The
                        backend sends a mean per bucket of time (/api/streams/series).
                        d3 does the arithmetic (scales, ticks, the line's path) and React writes the SVG; chart.ts
                        has the calculations that need no drawing
                        With its `detail` prop (Plant trends) it also draws a pale band from the lowest to the highest reading,
                        lab results as diamonds in the chart of their sensor, and stretches of time to shade, it can put charts
                        of the same quantity on one scale (Same scale), and it has room for what a page adds over and under the charts (PlotDetail)
    trends/             the pages about the plant, for operators: Plant overview, Plant trends, Alarms,
                        Configuration, the filter runs and Lab check. PlantPages holds
                        what they share: one stretch of time (a zoom into the plot changes no other page), the picked
                        streams, and the way from an event or a lab stream to the plot and back.
                        TrendsView: PickerGrid (a grid of parameters by places; picker.ts has the arithmetic) and the Plot
                        window with EventTrack over it (what happened, on the same time axis), EventPeek (a few words about
                        the mark that was clicked) and ExportCsv. AlarmsView: the list of events beside EventDetails.
                        OverviewView: the plant at one moment. ConfigurationView: what was in use
                        (InUseChart) and what was changed. RunsView: each filter from one backwash to the next
                        (filterRuns.ts has the arithmetic, RunCurves draws a run over the others).
                        LabView: sensors against the lab (labSummary.ts). RangeBar sets the range where there is no plot.
                        Everything comes from the backend's site profile (GET /api/site), so nothing in this folder is about
                        one plant. The GUI opens on Plant trends when there is a profile, and only then has the other two
    dashboard/          Dashboard page: several dashboards to switch between, make and delete. The Plot window adds
                        to one from its title bar (a list of the dashboards, a name box and Add as plot, or Add as
                        gauges). A dashboard shows its gauges in one block (GaugeWindow, Gauge: the newest reading of
                        a stream on a dial between limits set by hand, or else its lowest and highest value of the
                        last week; gauge.ts has the arithmetic), then each plot in a Plot window of its own with the
                        streams and the stretch of time it was kept with. All of it reads again at the Refresh Rate
                        setting. dashboards.ts keeps the dashboards in the browser (localStorage)
    query/              QueryWorkspace owns the steps and runs them -> Query builder (StepEditor, steps.ts),
                        Query results (display.ts, options.ts, ResultOptionsPanel, ExportButtons), Python window
    graph/              Graph window: the graph of the last Run, drawn by GraphCanvas (React Flow, dagre layout)
    drivers/            Drivers window
    status/             Status button: its dot is the worst of the checks in useStatusRows.ts
    settings/           Settings button and window (fields.ts describes each setting; useSettings saves them)
    sidebar/            menu button and sidebar tabs
    docs/               Documentation tab; tutorials are markdown in docs/content/tutorials/
tests/                  mirrors src/; tests/support/ holds setup.ts, mockFetch.ts and fixtures.ts
```

## Conventions

- Function components and hooks; string-union types for state (`PollResult`, `SaveState`, `Tone`).
- Comments explain React and TypeScript ideas for newcomers. Keep them short.
- A bug fix carries a `// Fixes: <what went wrong>` comment where the fix is, and a test that would have caught it.
- Every panel is a `Window`: pass `title`, `area` (its cell in `.operator-grid`) and `source`, so sample data is
  flagged the same way everywhere. A new window also needs a cell in `grid-template-areas` in `App.css`, and its
  place in `App.tsx` must match its place on screen (that is the Tab key order; `tests/App.test.tsx` checks it).
- A page is a sidebar tab: add it to `VIEWS` in `sidebar/pages.ts` and give it a `tabpanel` in `App.tsx`. A panel
  whose tab is not selected is hidden, not removed, so its components are on the page from the start. The Dashboard
  is the exception: its plots would each ask the backend for history before anyone looks at them.
- The backend decides whether data is live or sample (`source: 'live' | 'sample'`); the frontend only shows it.
- A panel that folds up hides its contents (`hidden`) instead of removing them, so typed text and polling survive.
- To add a status check: a backend route and test, its type in `api/types.ts`, a `describe*` function in
  `status/describe.ts`, and a poll and row in `status/useStatusRows.ts`.

## Tests

Vitest and React Testing Library in a simulated browser (jsdom). Tests live in `tests/`, one file per source file
or component, in the same folders as `src/`.

- `mockFetch({ 'GET /api/streams': { body: { ... } } })` (`tests/support/mockFetch.ts`) replaces `fetch` with a fake
  backend. A request with no matching route fails like a network error, which is how a stopped backend looks.
- Find windows by their title: `screen.getByRole('region', { name: 'Streams' })`.
- Hooks that poll or wait use fake timers (`vi.useFakeTimers()`); see `tests/hooks/`.
- A test that checks every request URL must allow for the Python window's debounced `POST /api/query/python`.
- `npm run build` type-checks the tests too (`tsconfig.test.json`).

Test packages are pinned to versions that still run on Node 20.19 (Vitest 4, jsdom 28, jest-dom 6). Install packages
with npm 11 (`npx npm@11 install ...`): npm 10 removes the `libc` fields from `package-lock.json`.

### Stream selection tests

How picking streams is covered (the user-facing behavior is in the tutorial "Find a stream and look at its readings").

`tests/components/layout/layout.test.tsx` (`DataTable row selection`):

| Test | What it checks |
| --- | --- |
| has plain rows unless it is given a click handler | Without `onRowClick` a row is not focusable and has no `aria-selected`. |
| reports the clicked row, with the event so the caller can read modifier keys | A plain click and a Ctrl-click both reach `onRowClick`, and the event says which. |
| marks the selected rows, and only those | `aria-selected` is true for the rows `selected` names. |
| can be used from the keyboard: a row takes focus, and Enter or Space clicks it | Tab reaches a row and Enter or Space picks it. |

`tests/components/streams/StreamsWindow.test.tsx` (`StreamsWindow selection`):

| Test | What it checks |
| --- | --- |
| marks the selected streams, and only those | The `selected` points are marked in the table. |
| selects just the clicked stream, replacing an earlier selection | A plain click calls `onSelect` with that stream alone. |
| adds a stream to the selection on Ctrl-click, and on Cmd-click | Both modifier keys add to the selection. |
| takes a selected stream out of the selection on Ctrl-click | Ctrl-clicking a selected stream removes it. |
| selects with Enter on a focused row | The keyboard picks a stream like a click. |

`tests/components/query/StreamSelection.test.tsx` (what Query results does with the `streams` prop):

| Test | What it checks |
| --- | --- |
| sends nothing and keeps the empty prompt while no stream is picked | No request for an empty selection. |
| shows the picked streams as rows of the metadata table | The rows, the "2 streams selected" label and the request body. |
| says "1 stream selected" for a single stream | The label is singular for one stream. |
| asks again when the picks change, and shows the newest answer | A new selection sends a new request. |
| does not ask again when it is rendered again with the same picks | The same points in a new array send nothing. |
| clears the results when the last pick is taken off, instead of leaving a table of streams no longer picked | An empty selection empties the window and goes back to the metadata view, sending nothing. |
| can view the readings of the picked streams without any builder step, and go back to the metadata | View readings and Back to metadata use the streams route, never the builder's. |
| keeps the readings view when the picks change | New picks are asked for as readings while in that view. |
| goes back to the builder results when Run is pressed in the query builder | Run takes the window back to the builder's query. |
| does not clear the picked streams readings when the builder steps are edited | Editing steps leaves the streams' readings alone. |
| shows a rejected selection in the results window and no old table | A 400 shows as an alert, with no stale table. |
| flags sample rows | Sample rows carry the Sample data flag. |
| shows the answer to the newest picks even when an older request answers last | A late answer to an older pick is dropped. |

`tests/App.test.tsx` checks the wiring: clicking and Ctrl-clicking rows in the Streams window reaches the results window.

### Result options tests

How the readings view, its aggregation panel and export are covered (tutorials "Look at readings and shape them" and "Export your results").

`tests/components/query/exportTable.test.ts` (the text of each export format, no browser needed):

| Test | What it checks |
| --- | --- |
| `toCsv`: writes the headers and one line per row, with a missing value left empty | Header line, one line per row, `CRLF` line ends, empty field for `null`. |
| `toCsv`: quotes a field with a comma, a quote or a line break, and doubles the quotes inside | `a, b`, `say "hi"` and a two-line cell come out as valid CSV. |
| `toJson`: writes one object per row, keyed by header, with null for a missing value | The JSON parses to a list of objects with the page's column names. |
| `toJson`: numbers repeated headers so no column overwrites another | Three `Flow` columns become `Flow`, `Flow (2)` and `Flow (3)`. |
| `toText`: writes tab-separated lines, a missing value left empty | Header line and rows joined by tabs. |
| `toText`: turns a tab or line break inside a cell into a space so the columns stay aligned | A cell with a tab and a newline stays on one line. |
| `toFormat` and `exportFileName`: picks the writer for the format | Each format name gets its own writer. |
| `toFormat` and `exportFileName`: names the file after what was exported, the day and the format | `query-readings-2026-11-08.csv`, with the month and day zero-padded. |
| `toFormat` and `exportFileName`: uses the name the user typed, adds the extension once and drops characters a file name cannot hold | A typed name is cleaned and gets one extension; a name of only dots falls back to the default. |

`tests/components/query/ExportButtons.test.tsx` (the buttons, with the browser's download caught so the saved file can be read):

| Test | What it checks |
| --- | --- |
| is disabled before a run and when nothing matched, and says why | The three buttons are disabled with an explanation until there are rows. |
| saves the table as a CSV, JSON or text file named after the view and the day | Each button saves a file with the right name, type and content. |
| saves under the name the user typed, with the format added | A typed name is used, with the extension added. |
| asks for a file name and disables the name box with nothing to export | The name box has a prompt and is disabled until there are rows. |
| says that only the rows shown are exported when the result was cut off | The note appears only for a truncated result. |
| exports the metadata with the names it shows, not the identifiers | The metadata file has `Feed flow`, not `wbs:flow-1`. |
| exports the readings with the same entity and stream names as the table header | The readings file has `Pump 1 \| Intake In (Flow Rate)`, as the page does. |

`tests/components/query/ResultOptions.test.tsx` renders the query windows against a fake backend:

| Test | What it checks |
| --- | --- |
| starts with the metadata and no aggregation panel | A fresh page shows no Data aggregation panel and no Back to metadata button. |
| disables View readings until the query has a measurements step, and says why | The button is disabled with an explanation, then enabled once a measurements step exists. |
| sends only the steps for a plain run | A normal Run sends no options, so it is the request it always was. |
| runs the same steps for readings, shows them as returned and opens the aggregation panel below them | View readings re-sends the same steps with the readings options; times are not shortened like identifiers. |
| shows a stream as where and what, keeping the full name on hover | A long stream name is shortened in the header and the original is the hover text. |
| puts the entity of each stream on top of its column, one heading over the streams that share it | Wide columns named `Pump 1 \| ...` get a `Pump 1` heading spanning both of its streams, with the stream names under it and Time across both header rows. |
| applies a limit, an order and a layout from the panel | Apply sends the readings per stream, order and layout chosen. |
| groups readings by stream with every aggregate, and fixes the layout while grouped | Summarize with offers all seven aggregates, Layout is disabled, and Apply sends the group-by and aggregate. |
| goes back to the metadata, and the panel goes away | Back to metadata re-runs without options and hides the panel. |
| drops the stale readings when a step is edited, back to an empty metadata view | Editing a step clears the readings so they are not read as the new query's. |
| shows a rejected option in the results window, beside the options, and not in the builder | A 422 for a bad option appears as a readable message in the results window. |
| still lists the closest matches in the builder when View readings meets unmatched text, since the pick list is there | Unmatched text goes to the builder whichever window started the run. |

`tests/components/query/options.test.ts` (the request the options become):

| Test | What it checks |
| --- | --- |
| sends nothing for the metadata table | The default options produce no `options` field. |
| sends the newest readings in the wide layout for View readings | View readings sends readings, newest first, wide, with no limit so the backend default applies. |
| sends the limit, order and layout that were chosen | Chosen values are sent as they are. |
| sends a group-by as a list with its aggregate | The single group-by column becomes a list, with its aggregate. |

`tests/components/query/display.test.ts` (readable names for the readings table):

| Test | What it checks |
| --- | --- |
| `readableStream`: shortens (three examples) | `...__intake in flow rate` becomes `Intake In (Flow Rate)`, keeping in and out. |
| `readableStream`: drops the node part ... keeps acronyms | A label with no where and what keeps only its own words, and `PXR` and `RO` stay as written. |
| `readableStream`: still shortens a label that has no node part | A label without the double underscore is still reshaped. |
| `readableStream`: shows the unit after the stream, whether or not an entity comes first | `... [unit: M3-PER-HR]` becomes `... [M3-PER-HR]`. |
| `readableStream`: keeps the entity in front of the stream exactly as it is named | `Pump 1 \| ...__intake in flow rate` becomes `Pump 1 \| Intake In (Flow Rate)`; the entity is never shortened or recapitalized. |
| `readableHeaders`: names the fixed columns in plain words | `time`, `data_alias`, `property_id`, `value_numeric` and `value_text` get plain names; the time says it is UTC. |
| `readableHeaders`: names an entity column that Acquirium named after a class identifier by the readable end of it | An entity column `s223:Pump` (a picked class, alias left blank) is headed `Pump`. |
| `readableHeaders`: names a summary column after its aggregate | `mean(value)` becomes `Mean Value`, and `count` becomes `Count`. |
| `readableHeaders`: shortens the stream columns | Stream columns are shortened while Time stays. |
| `readableHeaders`: tells a stream going in from one coming out of the same thing | `brine in` and `brine out` stay different headers. |
| `readableHeaders`: tells the same stream of two entities apart and names the entity column | Two pumps' identical streams stay two headers, and an entity column (`Pump`) keeps its name. |
| `readableHeaders`: falls back to the whole names when two streams still shorten to the same text | Identical shortened headers keep their full names. |
| `displayTable`: names an alias column that Acquirium named after a class identifier by the readable end of it | The metadata columns `s223:Pump` and `s223:Pump_data` are headed `Pump` and `Pump_data`. |
| `withoutEmptyTextValues`: leaves the text value column out when every reading is a number | An all-numeric narrow table has no Text Value column. |
| `withoutEmptyTextValues`: keeps it when a reading has text, and leaves tables without it alone | One text reading brings the column back. |
