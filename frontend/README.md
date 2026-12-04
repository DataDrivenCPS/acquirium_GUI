# Frontend

The operator page: a React + TypeScript + Vite app. It reads everything from the backend through
relative `/api/...` URLs, which Vite's dev server proxies to `http://127.0.0.1:8000` unchanged: the
backend serves its API under `/api` (see `vite.config.ts`).

This folder's `package.json` is also the project's launcher: `npm install` here sets up the Python
environments too, and `npm run dev` starts the backend along with the page. See the
[root README](../README.md) for the full setup.

## Scripts

Run every command from this folder; there is no `package.json` anywhere else.

| Command | What it does |
| --- | --- |
| `npm install` | Installs packages, then runs `uv sync` for `../backend` |
| `npm run dev` | Backend on :8000 and the page on :5173 together; Ctrl+C once stops both |
| `npm run dev:web` / `npm run dev:api` | Only the page / only the backend |
| `npm start` | Builds the page, then serves it and the API from the backend alone on :8000 (flags after `--` go to the backend) |
| `npm test` | Backend (fast), then frontend tests |
| `npm run test:frontend` | Frontend tests once (Vitest) |
| `npm run test:watch` | Frontend tests, re-run on every save |
| `npm run test:backend` | The fast Python tests |
| `npm run build` | Type-checks the app and the tests (`tsc -b`), then builds the page into `../backend/acquirium_gui/web/` (generated, gitignored) |
| `npm run build:wheel` | `npm run build`, then builds the installable wheel into `../backend/dist/` |
| `npm run lint` | oxlint |

`npm run dev` starts Vite with `node node_modules/vite/bin/vite.js` rather than `vite`. On Windows
the `vite` command is a batch file, and Ctrl+C makes `cmd.exe` stop to ask "Terminate batch job
(Y/N)?", which made it look as if one Ctrl+C wasn't enough.

## Layout

```
src/
  App.tsx, App.css        header (title + status button, top right) over the operator grid. Grid rows (App.css):
                          streams | graph, builder | python, results, drivers
  api/types.ts            shapes of the backend's JSON; keep in sync with backend/acquirium_gui/server.py
  api/http.ts             postJson(): POST helper with readable errors (ApiError)
  format.ts               formatValue, formatTime
  hooks/                  usePolledJson (GET every 3 s; failures before its first success are 'starting',
                          later ones 'unreachable'), useDebouncedPost (POST once edits pause)
  components/layout/      Window (titled, collapsible panel; flags sample data), DataTable,
                          PolledBody, CollapseToggle
  components/streams/     Streams window and its filter; a click or Ctrl/Cmd-click on a row selects streams
                          (the selection lives in App and goes to QueryWorkspace as `streams`)
  components/graph/       Graph window (placeholder)
  components/drivers/     Drivers window
  components/query/       QueryWorkspace owns the steps -> builder (StepEditor, steps.ts) and results windows;
                          and the Python window (the steps as a Python script, with a Copy button)
  components/status/      status panel (collapsible)

## Conventions

- Function components and hooks; string-union types for state (`PollResult`, `RunState`, `Tone`).
- Code carries beginner-friendly comments that explain React and TypeScript ideas. Keep that style.
- Every panel is a `Window`: pass `title`, `area` (its cell in `.operator-grid`) and `source`, so
  sample data is flagged the same way everywhere. A new window also needs a cell in
  `grid-template-areas` in `App.css`, and its place in `App.tsx` should match its place on screen
  (that's the Tab key order; `tests/App.test.tsx` checks it).
- The backend decides whether data is live or sample (`source: 'live' | 'sample'`); the frontend
  only displays that.

## Tests

Vitest with React Testing Library in a simulated browser (jsdom). Tests live in `tests/`, one file
per source file or component, in the same folders as `src/`.

- `tests/support/mockFetch.ts` replaces `fetch` with a fake backend:
  `mockFetch({ 'GET /api/streams': { body: { ... } } })`. A request with no matching route fails
  like a network error, which is how a stopped backend looks.
- Find windows by their title: `screen.getByRole('region', { name: 'Streams' })`.
- Hooks that poll or wait use fake timers (`vi.useFakeTimers()`); see `tests/hooks/`.
- `npm run build` type-checks the tests too (`tsconfig.test.json`).

Test packages are pinned to versions that still run on Node 20.19 (Vitest 4, jsdom 28,
jest-dom 6). Install packages with npm 11 (`npx npm@11 install ...`): npm 10 removes the `libc`
fields from `package-lock.json`.

### Stream selection tests

How clicking streams is covered (see the root README, "Selecting streams").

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
| leaves the last results showing when the picks are cleared | An empty selection keeps the table and sends nothing. |
| can view the readings of the picked streams without any builder step, and go back to the metadata | View readings and Back to metadata use the streams route, never the builder's. |
| keeps the readings view when the picks change | New picks are asked for as readings while in that view. |
| goes back to the builder results when Run is pressed in the query builder | Run takes the window back to the builder's query. |
| does not clear the picked streams readings when the builder steps are edited | Editing steps leaves the streams' readings alone. |
| shows a rejected selection in the results window and no old table | A 400 shows as an alert, with no stale table. |
| flags sample rows | Sample rows carry the Sample data flag. |
| shows the answer to the newest picks even when an older request answers last | A late answer to an older pick is dropped. |

`tests/App.test.tsx` checks the wiring: clicking and Ctrl-clicking rows in the Streams window reaches the results window.

### Result options tests

How the readings view and its aggregation panel are covered (see the root README, "Aggregating readings").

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

`tests/components/query/ExportButtons.test.tsx` (the buttons, with the browser's download caught so the saved file can be read):

| Test | What it checks |
| --- | --- |
| is disabled before a run and when nothing matched, and says why | The three buttons are disabled with an explanation until there are rows. |
| saves the table as a CSV, JSON or text file named after the view and the day | Each button saves a file with the right name, type and content. |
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
| shows a rejected option as the builder error, like any rejected query | A 422 for a bad option appears as a readable message in the builder. |

`tests/components/query/options.test.ts` (the request the options become):

| Test | What it checks |
| --- | --- |
| sends nothing for the metadata table | The default options produce no `options` field. |
| sends the newest readings in the wide layout for View readings | View readings sends readings, newest first, wide, with no limit so the backend default applies. |
| sends the limit, order and layout that were chosen | Chosen values are sent as they are. |
| sends a group-by as a list with its aggregate | The single group-by column becomes a list, with its aggregate. |

`tests/components/query/display.test.ts` (readable names, added to the existing file):

| Test | What it checks |
| --- | --- |
| `readableStream`: shortens (three examples) | `...__intake in flow rate` becomes `Intake In (Flow Rate)`, keeping in and out. |
| `readableStream`: drops the node part ... keeps acronyms | A label with no where and what keeps only its own words, and `PXR` and `RO` stay as written. |
| `readableStream`: still shortens a label that has no node part | A label without the double underscore is still reshaped. |
| `readableStream`: keeps the entity in front of the stream exactly as it is named | `Pump 1 \| ...__intake in flow rate` becomes `Pump 1 \| Intake In (Flow Rate)`; the entity is never shortened or recapitalized. |
| `readableHeaders`: names the fixed columns in plain words | `time`, `data_alias`, `property_id`, `value_numeric` and `value_text` get plain names. |
| `readableHeaders`: names a summary column after its aggregate | `mean(value)` becomes `Mean Value`, and `count` becomes `Count`. |
| `readableHeaders`: shortens the stream columns | Stream columns are shortened while Time stays. |
| `readableHeaders`: tells a stream going in from one coming out of the same thing | `brine in` and `brine out` stay different headers. |
| `readableHeaders`: tells the same stream of two entities apart and names the entity column | Two pumps' identical streams stay two headers, and an entity column (`Pump`) keeps its name. |
| `readableHeaders`: falls back to the whole names when two streams still shorten to the same text | Identical shortened headers keep their full names. |
