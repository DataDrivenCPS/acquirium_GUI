# query_builder

Turns the page's query builder steps into an Acquirium query, runs it, and shapes the answer. Imported as
`from acquirium_gui.query_builder import ...` (exports in `__init__.py`).

| File | What it does |
| --- | --- |
| `query_spec.py` | Step models and `QuerySpec` (validation; bad steps are a 422), `to_calls` / `apply_calls`, `build_query` (checks + calls), `run_query`, `to_python`, `query_attributes` |
| `resolve.py` | `resolve_text`: the one node typed text names, or `ResolutionError` with the closest candidates |
| `readings.py` | `pull_readings`: a query's readings, tagged with the entity and unit of each stream |
| `shaping.py` | `ResultOptions` and `shape_readings`: limit, order, wide/narrow layout, group-by and aggregate |
| `streams_query.py` | `run_streams`: the same answer for streams picked in the Streams window instead of steps |

## Steps

Each step becomes one call on Acquirium's explore `Query`, chained onto `acq.query()`. Unset fields are left out so
Acquirium's defaults apply.

| Step `kind` | Becomes | Notes |
| --- | --- | --- |
| `entity` | `.entity(cls, uri=, alias=, **filters)` | |
| `related` | `.related(cls, uri=, alias=, frm=, via=, direction=, max_depth=, nearest=, **filters)` | from an earlier alias to related things |
| `measurement` | `.measurement(frm=, alias=, direction=, max_depth=, nearest=, **filters)` | measurement properties; every stream if it is the first step |
| `where` | `.where(target, **filters)` | needs at least one filter |
| `include` | `.include(*names, of=, required=)` | extra columns (no button on the page yet) |
| `refocus` | `.refocus(alias)` | point the query at an existing alias |

A filter is `{"attr": "medium", "value": "brine", "exclude": false}`; `exclude: true` becomes `medium=Not("brine")`.
An entity or related step with no class and no alias is named `entity 1`, `related 2`, ... after its position.

`run_query(acq, spec)` returns `{"columns", "rows", "total_rows", "truncated"}`: at most the `results.max_rows`
setting's rows, every cell as text or null. An empty spec is a `ValueError` (400). `to_python(spec, address)` writes the
same calls as a standalone script that connects with `acquirium.init(address=...)` and prints `.metadata()`, without
the label includes `run_query` adds.

## Result options

`QuerySpec.options` picks the table a run returns. The default is the metadata table (what matched), which is never
shaped. `view: "readings"` pulls the values of the matched streams instead; it needs a measurement step, and these
options shape it (a limit or group-by with the metadata view is rejected):

| Option | Effect |
| --- | --- |
| `limit` | readings per stream: 100 when unset, at most 100,000 |
| `order` | `desc` (default) is newest first, so a limit keeps the newest readings |
| `shape` | `wide` (a column per entity and stream) or `narrow` (a row per reading) |
| `group_by` | `data_alias` or `property_id`: one row per entity and stream, aggregating `value_numeric` |
| `aggregate` | `count`, `mean`, `min`, `max`, `sum`, `first`, `last` (`first`/`last` follow time) |

Acquirium limits and orders the pull, which is always narrow; the wide layout and grouping are polars calls after it,
and a grouped run ignores `shape`. The pull uses `cast_value="float"` so numbers stay in `value_numeric`, which the
aggregates read (`"str"` would leave every aggregate empty).

**Which entity a reading belongs to.** Acquirium's readings name a stream but not the entity it hangs off. The
metadata table does, so `pull_readings` joins the two on the stream's property:

- Each entity step adds a column, named by its alias, holding the entity's label (or identifier). A stream under
  several entities gets a row for each. A query with only measurements has no entity columns.
- A stream is named by its own label (`intake in flow rate`) rather than its node's alias (`Pump_data`).
- When streams have units, a `unit` column holds each one's short name (`M3-PER-HR`).
- Wide columns are named `<entity> | <stream> [unit: <unit>]`, sorted by entity and then stream. Two streams that
  would share a name get their property id added. Grouping adds the entity columns to the group keys.

## When text does not match

Class text, and filter values Acquirium matches by meaning (a medium, a unit; not literal attributes like a label),
go through `resolve_text` before the query is built. A text matches when its best score is at least
`resolution.min_score` (default 0.4) and the runner-up is more than `resolution.margin` (default 0.1) behind it;
`resolution.candidate_count` (default 5) is how many candidates are listed. These are user settings, read on every
call. Otherwise the route answers 400 with `{"detail", "candidates": [{"uri", "label", "score", "source"}], "text", "field"}`
(`field` is `"class"` or the filter's attribute), and the page lists the candidates to pick from. Two ontologies can
define the same name (`pump` is in ASHRAE 223 and the water ontology), so a plain name can be ambiguous.

## Safety

Acquirium writes filter literals and identifiers into SPARQL without escaping them. Before calling it, `build_query`:

- escapes literal values (a label, `data_source`, `app`),
- rejects identifier-like text that could break out of `<...>`,
- checks that an entity `uri` exists (Acquirium answers an unknown one with a made-up row),
- drops `label` (and, for readings, `unit`) from include steps, because a duplicate column crashes Acquirium.

New query features must go through the same checks.

## Names, not identifiers

The page avoids showing URIs: `run_query` adds `include("label")` after every entity and related step (measurements
already have a label column), candidates carry a label and a plain-words source, and the frontend merges each alias
column with its label column (`display.ts`). `SHOW_IDENTIFIERS` there is the switch for a future setting.

## Tests

From `backend/`:

```bash
uv run --extra dev python -m pytest tests/test_query_spec.py tests/test_resolve.py tests/test_result_options.py tests/test_streams_query.py
uv run --extra dev python -m pytest -m slow   # real queries on the WaterTAP data, see tests/README.md
```
