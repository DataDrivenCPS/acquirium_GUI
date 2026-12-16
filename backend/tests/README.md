# Backend tests

Run from `backend/` (or `npm run test:backend` from `frontend/` for the fast ones):

```bash
uv run --extra dev python -m pytest -m fast   # unit tests, about a second
uv run --extra dev python -m pytest -m slow   # start real Acquirium servers, 30–90 s
uv run --extra dev python -m pytest           # both
```

Use `python -m pytest` with `backend/` as the working directory, so `acquirium_gui` imports resolve.

## Writing a test

We work test-first: write a failing test, make it pass without breaking others, then refactor.

- Name files and functions `test_*` so pytest finds them, and put a one-line `# Asserts that ...` comment above each.
- Mark every test `fast` or `slow`. Also registered (`pyproject.toml`): `watertap` (the WaterTAP setup helpers) and
  `configneeded` (skips unless the server has data).
- A test that states wanted behavior for a known, unfixed bug is marked `xfail(strict=True)`: when the bug is fixed it
  reports an unexpected pass, and the marker goes.
- Never use real config files: write TOML strings from `config_stubs.py` to `tmp_path`.
- Route tests swap `server.acq` for a `SimpleNamespace` fake and use a `TestClient` without `with`, so the lifespan
  (which would start Acquirium) never runs. The `/query/*` route tests also swap the `query_builder` functions for
  fakes, so they check only the routes.

## What's here

| File | Covers |
| --- | --- |
| `conftest.py` | `watertap_config` and `watertap_server` fixtures; resets settings before each test |
| `test_<module>.py` | one module each: `config`, `drivers`, `flow`, `graph`, `sample_data`, `series`, `settings`, `streams`, and the helpers `acq_repo` and `config_stubs` |
| `acq_repo.py`, `config_stubs.py`, `fakes.py` | WaterTAP helpers, TOML templates, stand-in Acquirium payloads |
| `test_query_spec.py`, `test_resolve.py`, `test_result_options.py`, `test_streams_query.py` | the query builder, with fakes |
| `test_data_routes.py`, `test_settings_routes.py`, `test_status.py` | the routes, with a fake Acquirium |
| `test_cli.py`, `test_static.py`, `test_packaging.py` | the `acquirium-gui` launcher and its flags, serving the built page, the wheel's settings |
| `test_server.py`, `test_live_data.py`, `test_config_paths.py` | slow: a real Acquirium behind the app (metrics driver, `--config` paths) |
| `test_query_cases.py`, `test_watertap_values.py` | slow: awkward step combinations and known values on the WaterTAP data |
| `test_example.py` | a smoke test that pytest runs at all |

`test_streams.py` and `test_streams_query.py` use fake tables in Acquirium 0.4.1's real shape, so a rename in
Acquirium makes them fail instead of passing on stale fakes.

## WaterTAP test environment

Tests that need real streams run against the WaterTAP seawater-ro data in the Acquirium repo, so they need a local
clone of [Acquirium](https://github.com/DataDrivenCPS/acquirium). Without one they skip and say what is missing.

1. `acq_repo.find_acquirium_repo()` finds the clone: `ACQUIRIUM_REPO` if set, otherwise
   `~/Documents/Mines/Fall2026/acquirium`.
2. `acq_repo.watertap_skip_reason()` checks it has the WaterTAP driver, `src/acquirium/examples/seawater_ro/model.ttl`,
   the mapping JSON and at least one parquet file.
3. `acq_repo.write_watertap_config()` fills the `config_stubs.WATERTAP_PARQUET` template with a free port and the
   clone's path, and writes `acquirium.toml` to a temp folder.
4. The `watertap_config` fixture runs steps 1 to 3 and returns the config path.

The template loads only the parquet replay driver, so WaterTAP itself need not be installed and the data is the same
every run. To point at your clone:

```bash
export ACQUIRIUM_REPO=/path/to/acquirium        # bash/zsh
$env:ACQUIRIUM_REPO = "C:/path/to/acquirium"   # PowerShell
```

## Result options tests

All `fast`, with a fake Acquirium. They check how a run's readings are shaped (see the
[query_builder README](../acquirium_gui/query_builder/README.md#result-options)).

`test_result_options.py`:

| Test | What it checks |
| --- | --- |
| `test_default_options_are_the_plain_metadata_view` | A spec with no options is the metadata table, with nothing limited or grouped. |
| `test_limit_out_of_range_is_rejected` | A limit of 0, a negative one, or above the cap is rejected, so a pull is always bounded. |
| `test_unknown_option_values_are_rejected` | An unknown view, order, shape or aggregate is rejected. |
| `test_group_by_is_cleaned_and_unique` | Group-by names are trimmed and blanks dropped; a repeated name is rejected. |
| `test_metadata_view_rejects_shaping` | A limit or group-by without the readings view is rejected, not silently ignored. |
| `test_readings_narrow_are_sorted_by_time_newest_first_for_desc` | Ungrouped narrow readings are sorted by time across streams, newest first for `desc`. |
| `test_readings_narrow_are_sorted_by_time_oldest_first_for_asc` | They are oldest first for `asc`, even when pulled newest first. |
| `test_readings_narrow_sort_keeps_pulled_order_for_equal_times` | Readings with the same time keep their pulled order, so a stream's readings stay together. |
| `test_readings_wide_is_one_column_per_stream` | Wide readings have a time column and one column per stream, in the order asked for, with values as text. |
| `test_readings_group_by_stream_aggregates` | Grouping by stream gives the right mean, min, max, sum, first and last (one case each). |
| `test_readings_group_by_count` | Count is the number of readings per stream. |
| `test_readings_first_and_last_follow_time_not_pull_order` | First and last are earliest and latest in time even when the readings were pulled newest first. |
| `test_readings_group_by_rows_are_sorted` | Grouped rows are sorted by entity and stream, whatever order the readings were pulled in. |
| `test_readings_group_by_unknown_column_is_rejected` | Readings group only by the columns that identify a stream, and the error names them. |
| `test_readings_empty_pull_with_group_by_is_empty` | A pull with no readings stays an empty table instead of failing on missing columns. |
| `test_run_query_readings_passes_limit_and_order` | `run_query` hands the limit and order to Acquirium, lays the readings out wide, and returns every cell as text. |
| `test_run_query_readings_default_limit` | With no limit set, 100 readings per stream are pulled. |
| `test_run_query_readings_default_order_is_newest_first` | With no order set, the newest readings come first. |
| `test_run_query_readings_narrow_has_a_row_per_reading` | The narrow layout has the stream, point, time and value columns, one row per reading. |
| `test_run_query_readings_group_by_ignores_shape` | Grouping works whatever layout was chosen, since only the narrow one can be grouped. |
| `test_run_query_readings_without_measurements_is_rejected` | Readings need a measurements step; without one the run is rejected with a clear message. |
| `test_run_query_metadata_view_does_not_pull_readings` | The metadata view never asks Acquirium for readings and returns the table as it is. |
| `test_run_query_narrow_readings_name_their_entity` | Each reading has a column with the label of the entity its stream belongs to (two pumps with the same stream name stay apart). |
| `test_entity_without_a_label_shows_its_identifier` | An entity with no label is shown by its readable identifier, not left blank. |
| `test_run_query_wide_readings_put_the_entity_in_the_column_name` | Wide columns read `Pump 1 \| flow` and `Pump 2 \| flow`, so each pump's readings are in their own column. |
| `test_run_query_group_by_stream_keeps_entities_apart` | Grouping by stream gives one row (and mean) per pump, not one over both pumps. |
| `test_stream_under_two_entities_appears_for_each` | A stream that belongs to two entities is listed once for each. |
| `test_wide_columns_with_the_same_name_keep_their_property_id` | Two different streams that would share a wide column name get their property id added, so no readings are dropped. |
| `test_readings_without_an_entity_step_have_no_entity_columns` | A measurements-only query returns the plain narrow columns. |
| `test_wide_columns_are_grouped_by_entity` | All of an entity's wide columns sit together (entities in name order, streams in name order), so one heading spans them, even when its streams first have data in an interleaved order. |
| `test_streams_are_named_by_their_label` | A stream is named by its own label (`intake in flow rate`), not by the alias of its measurement node, in wide and narrow layouts. |
| `test_stream_without_a_label_keeps_its_alias` | A stream with no label keeps the alias Acquirium gave it, so a column is never nameless. |
| `test_wide_columns_carry_the_unit` | Wide column names end with each stream's unit, by its short name. |
| `test_stream_without_a_unit_keeps_its_plain_name` | A stream with no unit keeps its plain name while the others show theirs. |
| `test_narrow_readings_get_a_unit_column_only_when_there_are_units` | The narrow layout gets a unit column only when some stream has a unit. |
| `test_grouped_readings_show_the_unit_beside_the_stream` | Grouping by stream shows its unit without splitting it into more rows. |
| `test_readings_ask_for_the_unit_after_each_measurement` | The readings view asks Acquirium for each measurement's unit, never twice. |

`test_streams_query.py` (`run_streams`, for streams picked in the Streams window):

| Test | What it checks |
| --- | --- |
| `test_no_points_is_rejected` | An empty selection is rejected before any query is built. |
| `test_unknown_point_is_rejected` | A point that is not a stream is rejected, and the message names it. |
| `test_points_are_never_written_into_the_query` | Odd text in a point cannot reach the query, because points are only compared with Acquirium's tables. |
| `test_metadata_has_one_row_per_chosen_stream` | The metadata has exactly the chosen streams, in the order they were chosen. |
| `test_a_repeated_point_is_one_row` | A stream chosen twice is listed once. |
| `test_metadata_pulls_no_readings` | The metadata view never asks for readings. |
| `test_readings_are_wide_with_a_column_per_chosen_stream` | Wide readings have a time column and one column per chosen stream, named by its label. |
| `test_readings_leave_out_streams_that_were_not_chosen` | Readings of streams that were not chosen are not returned. |
| `test_narrow_readings_have_a_row_per_reading` | The narrow layout has one row per reading of the chosen streams. |
| `test_readings_can_be_grouped_and_aggregated` | Group-by and aggregate work on the chosen streams as they do for the query builder. |
| `test_limit_and_order_go_to_acquirium` | The limit and order are handed to Acquirium, which limits per stream. |

`test_data_routes.py` (the routes' side of result options and picked streams):

| Test | What it checks |
| --- | --- |
| `test_query_run_empty_readings_is_not_sampled` | An empty readings result is not replaced by the sample rows, which have the metadata layout. |
| `test_query_run_passes_result_options` | The options in the request reach `run_query` as parsed values. |
| `test_query_run_rejects_bad_result_options` | An out-of-range option gets a 422 before anything runs. |
| `test_query_streams_live` | The chosen points and options reach `run_streams` and the answer is flagged live. |
| `test_query_streams_options_default_to_metadata` | A request with only points asks for the metadata view. |
| `test_query_streams_rejected_selection` | An empty or invalid selection is a 400 with its message. |
| `test_query_streams_sample_without_live_data` | With no streams in Acquirium, the metadata view answers with the sample rows the streams window lists. |
| `test_query_streams_sample_readings_are_rejected` | Readings of sample streams are not made up: that is a 400. |
