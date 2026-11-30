import time
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from acq_repo import find_acquirium_repo, free_port, watertap_skip_reason, write_watertap_config
import acquirium_gui.__main__ as cli
import acquirium_gui.server as server

# The --config flag takes an absolute path or one relative to the working directory. These tests start the real
# Acquirium server from the WaterTAP config stub through cli.main, so they need an Acquirium checkout with the
# WaterTAP files and are skipped without one.
pytestmark = pytest.mark.slow


@pytest.fixture
def repo():
    repo = find_acquirium_repo()
    reason = watertap_skip_reason(repo)
    if reason:
        pytest.skip(reason)
    return repo


# Polls /api/streams until Acquirium reports live streams. The server is busy loading the stub's parquet driver at
# first, so early requests may time out or find only the sample streams.
def wait_for_live_streams(client, timeout=120.0, interval=2.0) -> dict:
    deadline = time.time() + timeout
    body = {}
    while time.time() < deadline:
        try:
            body = client.get("/api/streams").json()
            if body["source"] == "live" and body["streams"]:
                return body
        except Exception:  # Acquirium not answering yet
            pass
        time.sleep(interval)
    pytest.fail(f"no live streams after {timeout:.0f}s; last response: {body}")


@pytest.fixture
def started(monkeypatch):
    """Runs cli.main with uvicorn replaced by a client of the web app; returns what the running app reported."""
    monkeypatch.setattr(server, "startup_options", server.StartupOptions())  # restored after the test
    seen = {}
    def run(web, host, port):
        with TestClient(web) as client:
            seen["runtime"] = client.get("/api/runtime-info").json()
            seen["streams"] = wait_for_live_streams(client)
    monkeypatch.setattr(cli.uvicorn, "run", run)
    def launch(*argv):
        cli.main(["--dist", "no-built-frontend", *argv])
        return seen
    return launch


# Asserts the server started from the config at its resolved path and is serving the stub's streams
def assert_started_from(seen, config_path: Path):
    assert seen["runtime"]["config"] == str(config_path.resolve())
    assert seen["runtime"]["mode"] == "managed"
    assert any(stream["point"].startswith("wbs:") for stream in seen["streams"]["streams"])


# Asserts an absolute --config works from a working directory that holds no config
def test_absolute_config_path(repo, started, tmp_path, monkeypatch):
    config_dir = tmp_path / "config"
    config_dir.mkdir()
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    config = write_watertap_config(config_dir, free_port(), repo)
    monkeypatch.chdir(elsewhere)
    assert_started_from(started("--config", str(config.resolve())), config)


# Asserts a bare file name resolves against the working directory
def test_relative_config_path(repo, started, tmp_path, monkeypatch):
    config = write_watertap_config(tmp_path, free_port(), repo)
    monkeypatch.chdir(tmp_path)
    assert_started_from(started("--config", "acquirium.toml"), config)


# Asserts a relative path that climbs out of a subfolder and down into another one resolves against the working directory
def test_relative_config_path_through_parent_folder(repo, started, tmp_path, monkeypatch):
    config_dir = tmp_path / "config"
    config_dir.mkdir()
    work_dir = tmp_path / "work"
    work_dir.mkdir()
    config = write_watertap_config(config_dir, free_port(), repo)
    monkeypatch.chdir(work_dir)
    assert_started_from(started("--config", "../config/acquirium.toml"), config)


# Asserts a missing config is reported as an error by the lifespan, not silently replaced by the defaults
def test_missing_config_path_fails_to_start(started, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    with pytest.raises(Exception, match="does not exist"):
        started("--config", "missing.toml")
