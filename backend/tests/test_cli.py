from pathlib import Path
from types import SimpleNamespace
from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
import acquirium_gui.__main__ as cli
import acquirium_gui.server as server


@pytest.fixture
def launched(monkeypatch):
    """Replaces uvicorn and the web app factory so main() records what it would have started."""
    seen = SimpleNamespace(run=None, dist="unset")
    web = FastAPI()
    def create_web_app(dist):
        seen.dist = dist
        return web
    def run(app, host, port):
        seen.run = SimpleNamespace(app=app, host=host, port=port)
    monkeypatch.setattr(cli, "create_web_app", create_web_app)
    monkeypatch.setattr(cli.uvicorn, "run", run)
    monkeypatch.setattr(server, "startup_options", server.StartupOptions())  # restored after the test
    seen.web = web
    return seen


@pytest.mark.fast
def test_defaults():
    args = cli.parse_args([])
    assert args.address is None and args.config is None and args.dist is None
    assert args.host == "127.0.0.1" and args.port == 8008


@pytest.mark.fast
def test_every_flag_is_parsed():
    args = cli.parse_args(["--address", "http://127.0.0.1:8765", "--config", "a.toml", "--port", "9001", "--host", "0.0.0.0", "--dist", "somewhere"])
    assert args.address == "http://127.0.0.1:8765"
    assert args.config == "a.toml"
    assert args.port == 9001 and args.host == "0.0.0.0"
    assert args.dist == Path("somewhere")


@pytest.mark.fast
def test_port_must_be_a_number(capsys):
    with pytest.raises(SystemExit) as exit_info:
        cli.parse_args(["--port", "abc"])
    assert exit_info.value.code == 2


# Asserts that a later --port replaces an earlier one, which is how `npm run dev -- --port 8001` overrides the dev script's own --port 8000
@pytest.mark.fast
def test_a_later_port_flag_wins():
    assert cli.parse_args(["--port", "8000", "--address", "http://127.0.0.1:8000", "--port", "8001"]).port == 8001


@pytest.mark.fast
def test_help_lists_every_flag(capsys):
    with pytest.raises(SystemExit) as exit_info:
        cli.parse_args(["--help"])
    assert exit_info.value.code == 0
    text = capsys.readouterr().out
    for flag in ("--address", "--config", "--port", "--host", "--dist"):
        assert flag in text


@pytest.mark.fast
def test_main_hands_startup_options_to_the_server(launched):
    cli.main(["--address", "http://127.0.0.1:8765", "--config", "a.toml"])
    assert server.startup_options == server.StartupOptions(address="http://127.0.0.1:8765", config="a.toml")


@pytest.mark.fast
def test_main_runs_the_web_app_on_the_host_and_port(launched):
    cli.main(["--port", "9001", "--host", "0.0.0.0"])
    assert launched.run.app is launched.web
    assert launched.run.host == "0.0.0.0" and launched.run.port == 9001


@pytest.mark.fast
def test_main_defaults_to_localhost_8008_and_the_default_dist(launched):
    cli.main([])
    assert (launched.run.host, launched.run.port) == ("127.0.0.1", 8008)
    assert launched.dist == server.DEFAULT_DIST


@pytest.mark.fast
def test_main_passes_the_dist_flag(launched):
    cli.main(["--dist", "custom/build"])
    assert launched.dist == Path("custom/build")


@pytest.mark.fast
def test_old_environment_variables_have_no_effect(monkeypatch, tmp_path):
    inits = []
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("ACQUIRIUM_GUI_CONFIG", "FakeDirectory/missing.toml")
    monkeypatch.setenv("ACQUIRIUM_GUI_ADDRESS", "http://127.0.0.1:8765")
    monkeypatch.setattr(server, "startup_options", server.StartupOptions())
    monkeypatch.setattr(server.acquirium_lib, "init", lambda config=None, address=None: inits.append((config, address)) or SimpleNamespace(address="http://127.0.0.1:1"))
    monkeypatch.setattr(server.acquirium_lib, "shutdown", lambda: None)
    with TestClient(app=server.app):
        pass
    assert inits == [(None, None)]
