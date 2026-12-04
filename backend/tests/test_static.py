from pathlib import Path
from types import SimpleNamespace
from fastapi.testclient import TestClient
import pytest
import acquirium_gui.server as server

# The web app serves the built frontend at / and the existing API under /api.
# acquirium's runtime is faked so no real server starts.


@pytest.fixture
def fake_runtime(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)  # an empty working directory has no acquirium.toml to find
    monkeypatch.setattr(server, "startup_options", server.StartupOptions())
    monkeypatch.setattr(server.acquirium_lib, "init", lambda config=None, address=None: SimpleNamespace(address="http://127.0.0.1:1"))
    monkeypatch.setattr(server.acquirium_lib, "shutdown", lambda: None)


@pytest.fixture
def dist(tmp_path):
    folder = tmp_path / "dist"
    (folder / "assets").mkdir(parents=True)
    (folder / "index.html").write_text("<html><body>acquirium gui</body></html>")
    (folder / "assets" / "index-abc123.js").write_text("console.log('app')")
    return folder


@pytest.mark.fast
def test_root_serves_index_html(fake_runtime, dist):
    with TestClient(server.create_web_app(dist)) as client:
        response = client.get("/")
        assert response.status_code == 200
        assert "acquirium gui" in response.text
        assert response.headers["content-type"].startswith("text/html")


@pytest.mark.fast
def test_assets_are_served(fake_runtime, dist):
    with TestClient(server.create_web_app(dist)) as client:
        response = client.get("/assets/index-abc123.js")
        assert response.status_code == 200
        assert response.text == "console.log('app')"


@pytest.mark.fast
def test_api_routes_live_under_api_prefix(fake_runtime, dist):
    with TestClient(server.create_web_app(dist)) as client:
        assert client.get("/api/").json() == {"description": "Acquirium GUI Backend"}
        assert client.get("/api/runtime-info").json()["mode"] == "managed"


@pytest.mark.fast
def test_api_does_not_leak_to_the_root(fake_runtime, dist):
    with TestClient(server.create_web_app(dist)) as client:
        # /runtime-info is not a file in dist, so the static mount answers 404, not the API
        assert client.get("/runtime-info").status_code == 404


@pytest.mark.fast
def test_lifespan_runs_once_through_the_web_app(monkeypatch, fake_runtime, dist):
    started, stopped = [], []
    monkeypatch.setattr(server.acquirium_lib, "init", lambda config=None, address=None: started.append(1) or SimpleNamespace(address="http://127.0.0.1:1"))
    monkeypatch.setattr(server.acquirium_lib, "shutdown", lambda: stopped.append(1))
    with TestClient(server.create_web_app(dist)):
        assert started == [1]
    assert stopped == [1]


@pytest.mark.fast
def test_missing_dist_still_serves_the_api(fake_runtime, tmp_path):
    with TestClient(server.create_web_app(tmp_path / "does-not-exist")) as client:
        assert client.get("/api/").json() == {"description": "Acquirium GUI Backend"}
        assert client.get("/").status_code == 404


@pytest.mark.fast
def test_missing_dist_is_logged(fake_runtime, tmp_path, caplog):
    with caplog.at_level("WARNING"):
        server.create_web_app(tmp_path / "does-not-exist")
    assert "does-not-exist" in caplog.text


@pytest.mark.fast
def test_default_dist_is_the_web_folder_inside_the_package():
    # npm run build writes the page there, and the wheel carries it, so no Node is needed to serve it
    assert server.DEFAULT_DIST == Path(server.__file__).resolve().parent / "web"
    assert server.DEFAULT_DIST.parts[-2:] == ("acquirium_gui", "web")
