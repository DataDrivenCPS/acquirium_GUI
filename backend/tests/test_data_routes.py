from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
import acquirium_gui.server as server
from acquirium_gui.query_builder import QuerySpec, ResolutionError
from acquirium_gui.sample_data import SAMPLE_DRIVERS, SAMPLE_QUERY_RESULT, SAMPLE_STREAMS
from datetime import datetime, timezone
from acquirium_gui.series import MAX_SERIES, RANGES, RangeError
from acquirium_gui.server import app
from fakes import DRIVER

ACQUIRIUM_ADDRESS = "http://127.0.0.1:9999"
STREAM = {"point": "ns1:cpu_percent", "label": "CPU usage", "quantity_kind": None, "unit": "unit:PERCENT",
          "data_source": None, "latest_time": "2026-10-11T19:52:41+00:00", "latest_value": 15.5}
MEASUREMENT = {"steps": [{"kind": "measurement"}]}
ATTRIBUTE = {"name": "medium", "roles": ["data", "entity"], "doc": "carried medium"}
TABLE = {"columns": ["data"], "rows": [["ns1:cpu_percent"]], "total_rows": 1, "truncated": False}
CANDIDATES = [{"uri": "ns1:Pump", "label": "Pump", "score": 0.82}, {"uri": "ns1:Pipe", "label": "Pipe", "score": 0.78}]
EMPTY_TABLE = {"columns": ["data"], "rows": [], "total_rows": 0, "truncated": False}
GRAPH = {"nodes": [{"id": "urn:swro/P1", "label": "High-pressure Pump P1", "class": "Pump"},
                   {"id": "urn:swro/M1", "label": "Feed Mixer M1", "class": "Junction"}], 
                   "edges": [{"source": "urn:swro/P1", "target": "urn:swro/M1"}]}

@pytest.fixture
def api(monkeypatch):
    """A TestClient against a stand-in Acquirium. The lifespan never runs, so no real server starts."""
    monkeypatch.setattr(server, "acq", SimpleNamespace(address=ACQUIRIUM_ADDRESS))
    server.answers.clear()
    return TestClient(app=app)

# ---------- /streams ----------

# Asserts that live streams are returned and flagged live
@pytest.mark.fast
def test_streams_live(api, monkeypatch):
    monkeypatch.setattr(server, "live_streams", lambda acq, readings: [STREAM] if acq is server.acq else [])
    assert api.get("/streams").json() == {"source": "live", "streams": [STREAM]}

# Asserts that sample streams, flagged sample, stand in when Acquirium has none
@pytest.mark.fast
def test_streams_sample(api, monkeypatch):
    monkeypatch.setattr(server, "live_streams", lambda acq, readings: [])
    assert api.get("/streams").json() == {"source": "sample", "streams": SAMPLE_STREAMS}

# Asserts that the newest readings are read unless ?readings=false asks for the list without them
@pytest.mark.fast
@pytest.mark.parametrize("url, expected", [("/streams", True), ("/streams?readings=true", True), ("/streams?readings=false", False)])
def test_streams_reads_the_newest_readings_unless_asked_not_to(api, monkeypatch, url, expected):
    asked = []
    monkeypatch.setattr(server, "live_streams", lambda acq, readings: asked.append(readings) or [STREAM])
    assert api.get(url).json() == {"source": "live", "streams": [STREAM]}
    assert asked == [expected]

# ---------- /drivers ----------

# Asserts that the drivers Acquirium runs are returned and flagged live
@pytest.mark.fast
def test_drivers_live(api, monkeypatch):
    monkeypatch.setattr(server, "live_drivers", lambda address: [DRIVER] if address == ACQUIRIUM_ADDRESS else [])
    assert api.get("/drivers").json() == {"source": "live", "drivers": [DRIVER]}

# Asserts that sample drivers, flagged sample, stand in when Acquirium runs none
@pytest.mark.fast
def test_drivers_sample(api, monkeypatch):
    monkeypatch.setattr(server, "live_drivers", lambda address: [])
    assert api.get("/drivers").json() == {"source": "sample", "drivers": SAMPLE_DRIVERS}

# ---------- /streams/series ----------

SERIES = {"start": "2026-12-08T16:00:00+00:00", "end": "2026-12-15T16:03:14+00:00", "every_seconds": 1800,
          "aggregate": "mean", "series": [{"point": "ns1:cpu_percent", "times": ["2026-12-15T16:00:00+00:00"], "values": [15.5], "states": None}]}

# Asserts that the chosen points and the named range reach stream_series, and its answer is returned as it is
@pytest.mark.fast
def test_streams_series(api, monkeypatch):
    seen = []
    monkeypatch.setattr(server, "stream_series", lambda acq, points, span, window: seen.append((acq is server.acq, points, span, window)) or SERIES)
    response = api.post("/streams/series", json={"points": ["ns1:cpu_percent", "ns1:mem"], "range": "week"})
    assert response.status_code == 200
    assert response.json() == SERIES
    assert seen == [(True, ["ns1:cpu_percent", "ns1:mem"], "week", None)]

# Asserts that every named range is accepted, and that naming none asks for the last day
@pytest.mark.fast
def test_streams_series_ranges(api, monkeypatch):
    seen = []
    monkeypatch.setattr(server, "stream_series", lambda acq, points, span, window: seen.append(span) or SERIES)
    for span in RANGES:
        assert api.post("/streams/series", json={"points": ["ns1:cpu_percent"], "range": span}).status_code == 200
    api.post("/streams/series", json={"points": ["ns1:cpu_percent"]})
    assert seen == [*RANGES, "day"]

# Asserts that a start and an end, in place of a named range, reach stream_series as the window to read
@pytest.mark.fast
def test_streams_series_between_a_start_and_an_end(api, monkeypatch):
    seen = []
    monkeypatch.setattr(server, "stream_series", lambda acq, points, span, window: seen.append(window) or SERIES)
    body = {"points": ["ns1:cpu_percent"], "start": "2026-12-01T00:00:00.000Z", "end": "2026-12-04T00:00:00-07:00"}
    assert api.post("/streams/series", json=body).json() == SERIES
    assert seen == [(datetime(2026, 12, 1, tzinfo=timezone.utc), datetime(2026, 12, 4, 7, tzinfo=timezone.utc))]

# Asserts that no points, too many points, an unknown range, half a window, a window beside a range, and times with no time zone are rejected as invalid requests before anything is read
@pytest.mark.fast
@pytest.mark.parametrize("body", [
    {"points": []},
    {"points": [f"ns1:stream_{n}" for n in range(MAX_SERIES + 1)]},
    {"points": ["ns1:cpu_percent"], "range": "decade"},
    {"points": ["ns1:cpu_percent"], "start": "2026-12-01T00:00:00Z"},
    {"points": ["ns1:cpu_percent"], "end": "2026-12-01T00:00:00Z"},
    {"points": ["ns1:cpu_percent"], "range": "day", "start": "2026-12-01T00:00:00Z", "end": "2026-12-02T00:00:00Z"},
    {"points": ["ns1:cpu_percent"], "start": "2026-12-01T00:00:00", "end": "2026-12-02T00:00:00"},
])
def test_streams_series_invalid_request(api, monkeypatch, body):
    monkeypatch.setattr(server, "stream_series", lambda acq, points, span, window: pytest.fail("nothing should be read"))
    assert api.post("/streams/series", json=body).status_code == 422

# Asserts that a window that cannot be plotted (it ends before it starts, say) is a 400 with the reason, for the page to show
@pytest.mark.fast
def test_streams_series_refused_window(api, monkeypatch):
    def refuse(acq, points, span, window):
        raise RangeError("The start of the range must be before its end")
    monkeypatch.setattr(server, "stream_series", refuse)
    response = api.post("/streams/series", json={"points": ["ns1:cpu_percent"], "start": "2026-12-02T00:00:00Z", "end": "2026-12-01T00:00:00Z"})
    assert response.status_code == 400
    assert response.json()["detail"] == "The start of the range must be before its end"

# Asserts that a plot of days that are over is read once however often it is asked for, and one counted back from the newest reading each time
@pytest.mark.fast
def test_streams_series_are_kept(api, monkeypatch):
    seen = []
    monkeypatch.setattr(server, "stream_series", lambda acq, points, span, window: seen.append(points) or SERIES)
    over = {"points": ["ns1:cpu_percent"], "start": "2026-08-01T00:00:00Z", "end": "2026-08-04T00:00:00Z"}
    for body in (over, over, {**over, "points": ["ns1:mem"]}, {"points": ["ns1:mem"]}, {"points": ["ns1:mem"]}):
        assert api.post("/streams/series", json=body).json() == SERIES
    assert seen == [["ns1:cpu_percent"], ["ns1:mem"], ["ns1:mem"], ["ns1:mem"]]

# Asserts that an Acquirium too old to summarize readings is reported as a 501 with the reason, not as a crash
@pytest.mark.fast
def test_streams_series_needs_an_acquirium_that_buckets(api, monkeypatch):
    def refuse(acq, points, span, window):
        raise NotImplementedError("This Acquirium server cannot summarize readings over time")
    monkeypatch.setattr(server, "stream_series", refuse)
    response = api.post("/streams/series", json={"points": ["ns1:cpu_percent"]})
    assert response.status_code == 501
    assert response.json() == {"detail": "This Acquirium server cannot summarize readings over time"}

# ---------- /query/* ----------
# Most of these tests swap query_builder's functions for fakes and check only what the routes themselves
# do. The last two check /query/python with the real to_python.

# Asserts that the attribute list is passed through for the builder's filter menus
@pytest.mark.fast
def test_query_attributes(api, monkeypatch):
    monkeypatch.setattr(server, "query_attributes", lambda: [ATTRIBUTE])
    assert api.get("/query/attributes").json() == [ATTRIBUTE]

# Asserts that the steps are translated for this Acquirium's address
@pytest.mark.fast
def test_query_python(api, monkeypatch):
    calls = []
    monkeypatch.setattr(server, "to_python", lambda spec, address: calls.append((spec, address)) or "print(1)")
    response = api.post("/query/python", json=MEASUREMENT)
    assert response.status_code == 200
    assert response.json() == {"python": "print(1)"}
    assert calls == [(QuerySpec.model_validate(MEASUREMENT), ACQUIRIUM_ADDRESS)]

# Asserts that malformed steps are rejected before anything is translated
@pytest.mark.fast
def test_query_python_invalid_step(api):
    response = api.post("/query/python", json={"steps": [{"kind": "entity", "filters": [{"attr": "colour", "value": "red"}]}]})
    assert response.status_code == 422

# Asserts that a run returns the query's table, flagged live
@pytest.mark.fast
def test_query_run_live(api, monkeypatch):
    monkeypatch.setattr(server, "run_query", lambda acq, spec: TABLE if acq is server.acq else None)
    response = api.post("/query/run", json=MEASUREMENT)
    assert response.status_code == 200
    assert response.json() == {"source": "live", **TABLE}

# Asserts that an empty result is shown as-is when Acquirium has streams: the query simply matched nothing
@pytest.mark.fast
def test_query_run_empty_with_live_data(api, monkeypatch):
    monkeypatch.setattr(server, "run_query", lambda acq, spec: EMPTY_TABLE)
    monkeypatch.setattr(server, "has_streams", lambda acq: True)
    assert api.post("/query/run", json=MEASUREMENT).json() == {"source": "live", **EMPTY_TABLE}

# Asserts that an empty result is replaced by the flagged sample when Acquirium has no streams at all
@pytest.mark.fast
def test_query_run_sample_without_live_data(api, monkeypatch):
    monkeypatch.setattr(server, "run_query", lambda acq, spec: EMPTY_TABLE)
    monkeypatch.setattr(server, "has_streams", lambda acq: False)
    assert api.post("/query/run", json=MEASUREMENT).json() == {"source": "sample", **SAMPLE_QUERY_RESULT}

# Asserts that an empty readings pull is never replaced by the metadata sample: the rows would not fit the readings layout
@pytest.mark.fast
def test_query_run_empty_readings_is_not_sampled(api, monkeypatch):
    monkeypatch.setattr(server, "run_query", lambda acq, spec: EMPTY_TABLE)
    monkeypatch.setattr(server, "has_streams", lambda acq: False)
    body = {**MEASUREMENT, "options": {"view": "readings", "limit": 10}}
    assert api.post("/query/run", json=body).json() == {"source": "live", **EMPTY_TABLE}

# Asserts that the result options reach run_query as parsed values
@pytest.mark.fast
def test_query_run_passes_result_options(api, monkeypatch):
    seen = []
    monkeypatch.setattr(server, "run_query", lambda acq, spec: seen.append(spec.options) or TABLE)
    api.post("/query/run", json={**MEASUREMENT, "options": {"view": "readings", "limit": 10, "order": "asc", "group_by": ["data_alias"], "aggregate": "mean"}})
    assert (seen[0].view, seen[0].limit, seen[0].order, seen[0].group_by, seen[0].aggregate) == ("readings", 10, "asc", ["data_alias"], "mean")

# Asserts that out-of-range options are rejected by validation (422) before anything runs
@pytest.mark.fast
def test_query_run_rejects_bad_result_options(api, monkeypatch):
    monkeypatch.setattr(server, "run_query", lambda acq, spec: TABLE)
    assert api.post("/query/run", json={**MEASUREMENT, "options": {"limit": 0}}).status_code == 422

# Asserts that the chosen points and the result options reach run_streams, and the answer is flagged live
@pytest.mark.fast
def test_query_streams_live(api, monkeypatch):
    seen = []
    monkeypatch.setattr(server, "run_streams", lambda acq, points, options: seen.append((points, options)) or TABLE)
    body = {"points": ["ns1:cpu_percent", "ns1:mem"], "options": {"view": "readings", "limit": 10}}
    assert api.post("/query/streams", json=body).json() == {"source": "live", **TABLE}
    assert seen[0][0] == ["ns1:cpu_percent", "ns1:mem"] and (seen[0][1].view, seen[0][1].limit) == ("readings", 10)

# Asserts that the options are optional, so a bare list of points asks for the metadata view
@pytest.mark.fast
def test_query_streams_options_default_to_metadata(api, monkeypatch):
    seen = []
    monkeypatch.setattr(server, "run_streams", lambda acq, points, options: seen.append(options.view) or TABLE)
    api.post("/query/streams", json={"points": ["ns1:cpu_percent"]})
    assert seen == ["metadata"]

# Asserts that a rejected selection (empty, or not a stream) is a 400 with its message
@pytest.mark.fast
def test_query_streams_rejected_selection(api, monkeypatch):
    def reject(acq, points, options):
        raise ValueError("Select at least one stream")
    monkeypatch.setattr(server, "run_streams", reject)
    monkeypatch.setattr(server, "has_streams", lambda acq: True)
    response = api.post("/query/streams", json={"points": []})
    assert response.status_code == 400
    assert response.json()["detail"] == "Select at least one stream"

# Asserts that while Acquirium has no streams, the sample streams the window lists get the sample metadata rows
@pytest.mark.fast
def test_query_streams_sample_without_live_data(api, monkeypatch):
    def reject(acq, points, options):
        raise ValueError("No stream found for 'ns1:cpu_percent'")
    monkeypatch.setattr(server, "run_streams", reject)
    monkeypatch.setattr(server, "has_streams", lambda acq: False)
    body = api.post("/query/streams", json={"points": ["ns1:cpu_percent"]}).json()
    assert body == {"source": "sample", **SAMPLE_QUERY_RESULT}

# Asserts that readings of sample streams are not made up: the sample rows only stand in for the metadata table
@pytest.mark.fast
def test_query_streams_sample_readings_are_rejected(api, monkeypatch):
    def reject(acq, points, options):
        raise ValueError("No stream found for 'ns1:cpu_percent'")
    monkeypatch.setattr(server, "run_streams", reject)
    monkeypatch.setattr(server, "has_streams", lambda acq: False)
    response = api.post("/query/streams", json={"points": ["ns1:cpu_percent"], "options": {"view": "readings"}})
    assert response.status_code == 400

# Asserts that a rejected query (a ValueError: unknown alias, unresolvable text, ...) comes back as a 400 with its message
@pytest.mark.fast
def test_query_run_rejected_query(api, monkeypatch):
    def reject(acq, spec):
        raise ValueError("Could not resolve 'pmup' as class")
    monkeypatch.setattr(server, "run_query", reject)
    response = api.post("/query/run", json={"steps": [{"kind": "entity", "cls": "pmup"}]})
    assert response.status_code == 400
    assert response.json() == {"detail": "Could not resolve 'pmup' as class", "candidates": [], "text": None, "field": None}

# Asserts that a text that does not resolve confidently comes back as a 400 with its candidates for the pick list
@pytest.mark.fast
def test_query_run_unresolved_text_reports_candidates(api, monkeypatch):
    def reject(acq, spec):
        raise ResolutionError("No confident match for 'pmup'", CANDIDATES, "pmup", "medium")
    monkeypatch.setattr(server, "run_query", reject)
    response = api.post("/query/run", json={"steps": [{"kind": "entity", "cls": "pmup"}]})
    assert response.status_code == 400
    assert response.json() == {"detail": "No confident match for 'pmup'", "candidates": CANDIDATES, "text": "pmup", "field": "medium"}

# ---------- /query/resolve ----------

# Asserts that a confident match is returned for the builder to show
@pytest.mark.fast
def test_query_resolve_match(api, monkeypatch):
    monkeypatch.setattr(server, "resolve_text", lambda acq, text, kind: CANDIDATES[0] if (text, kind) == ("pump", "class") else None)
    response = api.post("/query/resolve", json={"text": "pump", "kind": "class"})
    assert response.status_code == 200
    assert response.json() == CANDIDATES[0]

# Asserts that the kind defaults to class
@pytest.mark.fast
def test_query_resolve_kind_defaults_to_class(api, monkeypatch):
    seen = []
    monkeypatch.setattr(server, "resolve_text", lambda acq, text, kind: seen.append(kind) or CANDIDATES[0])
    api.post("/query/resolve", json={"text": "pump"})
    assert seen == ["class"]

# Asserts that an unresolved text is a 400 with candidates, like a run
@pytest.mark.fast
def test_query_resolve_reports_candidates(api, monkeypatch):
    def reject(acq, text, kind):
        raise ResolutionError("Close matches for 'p'", CANDIDATES, "p")
    monkeypatch.setattr(server, "resolve_text", reject)
    response = api.post("/query/resolve", json={"text": "p"})
    assert response.status_code == 400
    assert response.json() == {"detail": "Close matches for 'p'", "candidates": CANDIDATES, "text": "p", "field": None}

# Asserts that blank text and unknown kinds are rejected as invalid requests
@pytest.mark.fast
@pytest.mark.parametrize("body", [{"text": "  "}, {"text": "pump", "kind": "colour"}])
def test_query_resolve_invalid_request(api, body):
    assert api.post("/query/resolve", json=body).status_code == 422

# Asserts that the real to_python answers with a script for this Acquirium's address
@pytest.mark.fast
def test_query_python_writes_the_script(api):
    response = api.post("/query/python", json=MEASUREMENT)
    assert response.status_code == 200
    assert ACQUIRIUM_ADDRESS in response.json()["python"]

# Asserts that no steps in a query is a 400 with a message, not a crash
@pytest.mark.fast
def test_query_python_without_steps(api):
    response = api.post("/query/python", json={"steps": []})
    assert response.status_code == 400
    assert "at least one step" in response.json()["detail"]


# ---------- /graph ----------


    # Asserts that the steps' graph comes back flagged live
@pytest.mark.fast
def test_graph_for_steps_live(api, monkeypatch):
    monkeypatch.setattr(server, "matched_graph", lambda acq, spec: GRAPH)
    response = api.post("/graph", json=MEASUREMENT)
    assert response.status_code == 200
    assert response.json() == {"source": "live", **GRAPH}

# Asserts that a rejected query is a 400 with its message
@pytest.mark.fast
def test_graph_rejected_query(api, monkeypatch):
    def reject(acq, spec):
        raise ValueError("Add at least one query step to see a graph")
    monkeypatch.setattr(server, "matched_graph", reject)
    response = api.post("/graph", json=MEASUREMENT)
    assert response.status_code == 400
    assert response.json()["detail"] == "Add at least one query step to see a graph"