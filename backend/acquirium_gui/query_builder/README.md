# query_builder

Turns the operator page's query builder steps into an Acquirium query, runs it, and reports text that
did not match a node. 

## What exists

- **The request format** (`query_spec.py`): the pydantic step models and `QuerySpec`, with their
  validation. Malformed steps get a 422.
- **`to_calls` / `apply_calls`**: each step becomes one `Call` on Acquirium's explore `Query`, and the
  calls are chained onto `acq.query()`. Unset options are left out so Acquirium's defaults apply.
- **`run_query(acq, spec)`**: runs `.metadata()` and returns `{"columns", "rows" (first `results.max_rows` of the settings),
  "total_rows", "truncated"}`. An empty spec raises `ValueError`.
- **Result options** (`shaping.py`): `QuerySpec.options` (`ResultOptions`) picks the table a run returns. The default
  is the metadata table, which is never shaped. `view: "readings"` pulls the values of the matched streams instead (`readings.py`)
  and shapes them by these options (a limit or group-by with the metadata view is rejected):

  | Option | Readings view |
  | --- | --- |
  | `limit` | readings per stream (100 when unset, at most 100,000) |
  | `order` | `desc` (default) is newest first, so a limit keeps the newest readings |
  | `shape` | `wide` (a column per entity and stream) or `narrow` (a row per reading) |
  | `group_by` | `data_alias` or `property_id`; one row per entity and stream, aggregating `value_numeric` |
  | `aggregate` | `count`, `mean`, `min`, `max`, `sum`, `first`, `last` (`first`/`last` follow time) |

  Grouping and the wide layout are polars calls after the pull (Acquirium only limits and orders); the pull is
  always narrow, and a grouped run ignores `shape`.

  **Which entity a reading belongs to.** Acquirium's readings name a stream (`data_alias`, `property_id`) but not
  the entity it hangs off. The metadata table does: each row pairs the entities of a match with the measurement
  point. `pull_readings` finds the measurement columns of that table (the ones whose values are the readings'
  properties), takes every other node column as an entity step, and joins on the property. The readings get one column
  per entity step, named by the step's alias, holding the entity's label (the metadata table's `<alias>.label`,
  else its identifier). A stream under several entities gets a row for each. Wide columns are named
  `<entity> | <stream>` and sorted by entity, then stream, so an entity's columns sit together (with the property id added only if two streams would otherwise share a name), and grouping
  adds the entity columns to the group keys. A query with no entity step
  (only measurements) has no entity columns. The stream itself is named by its own label
  (the metadata table's `<alias>.label` of the measurement node, e.g. `intake in flow rate`), because Acquirium's
  `data_alias` is only the node's alias (`Pump_data`); a stream with no label keeps that alias.

  Readings need a measurement step. Every cell of the answer is text (or null), as before.
  An empty readings pull is never replaced by the metadata sample rows. Checked on the WaterTAP seawater-ro
  data: grouping by stream and taking the mean gives real numbers. The pull uses `cast_value="float"`: numbers
  stay in `value_numeric`, which the aggregates work on, and anything that is not a number stays in `value_text`.
  (`cast_value="str"` would move every number into `value_text`, and every aggregate would come back empty.)
- **`query_attributes()`**: the attributes steps can filter on, from Acquirium's `REGISTRY`.
- **Text matching** (`resolve.py`; applies to class text and to filter values Acquirium matches by meaning, not to verbatim attributes like a label): `resolve_text(acq, text, kind)` returns the one node a text
  names, or raises `ResolutionError` carrying the closest candidates (and the text that failed).
  `run_query` checks every class and filter value this way before building the query.
- **`to_python(spec, address)`**: the same calls as a standalone script that connects with
  `acquirium.init(address=...)` and prints the `.metadata()` table. Leaves out the label includes
  `run_query` adds for the page. An empty spec raises `ValueError` (a 400 from the route).

| Step `kind` | Becomes | Main fields |
| --- | --- | --- |
| `entity` | `.entity(cls, uri=, alias=, **filters)` | `cls`, `uri`, `alias` |
| `related` | `.related(cls, uri=, alias=, frm=, via=, direction=, max_depth=, nearest=, **filters)` | from an earlier alias to related things |
| `measurement` | `.measurement(frm=, alias=, direction=, max_depth=, nearest=, **filters)` | measurement propertys; all streams if it's the first step |
| `where` | `.where(target, **filters)` | at least one filter |
| `include` | `.include(*names, of=, required=)` | extra output columns (no button in the page yet) |
| `refocus` | `.refocus(alias)` | point the query at an existing alias |

A filter is `{ "attr": "medium", "value": "brine", "exclude": false }`; `exclude: true` becomes
`medium=Not("brine")`.

## When text does not match

A text matches when its best score is at least the minimum candidate score setting (`resolution.min_score`,
default 0.4) and the runner-up is not within the candidate tie margin (`resolution.margin`, default 0.1)
of it. `resolution.candidate_count` (default 5) is how many candidates are asked for and listed. All three are
user settings (`acquirium_gui/settings.py`, kept in `backend/settings.json`) read on every call, so a change applies to the next run. Otherwise the backend answers 400 with
`{"detail", "candidates": [{"uri", "label", "score", "source"}], "text", "field"}` (`field` is "class" or the filter attribute the text was typed in), and the page lists the candidates.
Two ontologies can define the same name (`pump` is both an ASHRAE 223 and a water ontology class), so
a plain name can be reported as ambiguous.

## Safety

Acquirium writes filter literals and identifiers into SPARQL without escaping them. Before calling it,
`run_query` escapes literal values (a label, `data_source`, `app`), rejects identifier-like text that could
break out of `<...>`, checks that an entity `uri` exists (Acquirium answers an unknown one with a made-up
row), and drops `label` from include steps (a duplicate column crashes Acquirium).

## Names, not identifiers

The page avoids showing URIs. `run_query` adds `include("label")` after every entity and related step
(measurements already have a label column), candidates always carry a label and a plain-words source,
and the frontend merges each alias column with its label column (`display.ts`). TODO: a UI setting to
show identifiers (`SHOW_IDENTIFIERS`). Entities cannot yet be picked by name: Class text names a class.

## Tests

From `backend/`:

```bash
uv run --extra dev python -m pytest tests/test_query_spec.py tests/test_resolve.py   # fast
uv run --extra dev python -m pytest -m slow                                          # WaterTAP, see tests/README.md
```

See [backend/tests/README.md](../../tests/README.md) for the TDD workflow and the WaterTAP setup.
