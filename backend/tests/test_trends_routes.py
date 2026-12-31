import pytest
from fastapi.testclient import TestClient

import acquirium_gui.server as server
import acquirium_gui.timeseries as timeseries
from acquirium_gui.site import EMPTY
from plant import Plant, at, site, stream

STREAMS = [stream("a", label="Influent TOC", unit_name="ppm", location="influent", parameter="toc", flow_position=1)]
PROFILE = site(name="Test plant", timezone="UTC", clock="SCADA clock", opening={"from": "2026-09-01T00:00", "to": "2026-09-02T00:00"},
               locations=[{"id": "influent", "label": "Influent"}], parameters=[{"id": "toc", "label": "TOC"}],
               views=[{"label": "All TOC", "pick": [{"parameter": "toc"}]}], gaps={"signal": "beat"})
DAY = {"start": at(0).isoformat(), "end": at(24).isoformat()}

@pytest.fixture
def api(monkeypatch):
    plant = Plant({"a": [(at(1), 5.5)]})
    monkeypatch.setattr(server, "acq", plant.acq)
    monkeypatch.setattr(server, "site", PROFILE)
    monkeypatch.setattr(server, "catalog", lambda: STREAMS)
    server.answers.clear()
    monkeypatch.setattr(timeseries, "_post", plant.post)
    return TestClient(app=server.app)

# Asserts that the page gets the plant's name, clock, places, parameters and ready-made views
@pytest.mark.fast
def test_site(api):
    body = api.get("/site").json()
    assert (body["name"], body["timezone"], body["clock"], body["events"], body["lab"]) == ("Test plant", "UTC", "SCADA clock", True, False)
    assert body["locations"] == [{"id": "influent", "label": "Influent"}]
    assert body["views"] == [{"label": "All TOC", "pick": [{"parameter": "toc", "locations": []}], "from": None, "to": None}]
    assert body["filters"] is None and body["configuration"] is False
    assert body["opening"] == {"from": "2026-09-01T00:00", "to": "2026-09-02T00:00"}

# Asserts that without a profile the page still gets places and parameters, those the streams have
@pytest.mark.fast
def test_site_without_a_profile(api, monkeypatch):
    monkeypatch.setattr(server, "site", EMPTY)
    body = api.get("/site").json()
    assert (body["name"], body["events"], body["lab"], body["opening"]) == ("", False, False, None)
    assert [place["id"] for place in body["locations"]] == ["influent"]

# Asserts that the CSV comes as a file to save, named after the plant and the days in it
@pytest.mark.fast
def test_export(api):
    answer = api.get("/streams/export", params={**DAY, "point": "urn:a"})
    assert answer.headers["content-disposition"] == 'attachment; filename="test-plant_2026-09-01_2026-09-02.csv"'
    assert answer.text.splitlines() == ["Time (UTC),Influent TOC (ppm) [a]", "2026-09-01 01:00:00,5.5"]

# Asserts that an unknown stream and a stretch of time that ends before it starts are refused with the reason
@pytest.mark.fast
def test_refusals(api):
    assert "Not a stream: urn:b" in api.get("/streams/export", params={**DAY, "point": "urn:b"}).json()["detail"]
    assert api.get("/streams/export", params={"start": DAY["end"], "end": DAY["start"], "point": "urn:a"}).status_code == 400
    assert api.post("/events", json={"start": DAY["end"], "end": DAY["start"]}).status_code == 422
    assert "no [lab] table" in api.post("/lab/check", json=DAY).json()["detail"]
    assert "no [configuration] table" in api.post("/configuration", json=DAY).json()["detail"]
    assert "no [filters] table" in api.post("/filters/runs", json=DAY).json()["detail"]

# Asserts that what happened in the opening range is worked out at the start, so that the page has it at once, also when it writes the same moments in another zone
@pytest.mark.fast
def test_the_opening_is_prepared(api, monkeypatch):
    asked = []
    monkeypatch.setattr(server, "find_events", lambda acq, site, streams, start, end: asked.append((start, end)) or {"events": [], "notes": []})
    plotted = []
    monkeypatch.setattr(server, "stream_series", lambda acq, points, span, window, spread: plotted.append((points, window)) or {})
    server.prepare_opening()
    assert asked == [(at(0), at(24))]
    assert plotted == [(["urn:a"], (at(0), at(24)))]
    api.post("/streams/series", json={**DAY, "points": ["urn:a"], "spread": True})  # as the page asks for its first view
    assert len(plotted) == 1
    assert api.post("/events", json={"start": "2026-08-31T17:00:00-07:00", "end": "2026-09-01T17:00:00-07:00"}).json() == {"events": [], "notes": []}
    assert len(asked) == 1
    api.post("/events", json={**DAY, "end": at(25).isoformat()})
    assert len(asked) == 2
