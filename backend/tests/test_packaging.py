import importlib
import tomllib
from pathlib import Path
import pytest

BACKEND = Path(__file__).resolve().parents[1]
PYPROJECT = tomllib.loads((BACKEND / "pyproject.toml").read_text(encoding="utf-8"))

# The backend ships as a wheel: `pip install` or `uvx` gives the acquirium-gui command, with the built page
# inside the package, so running it needs Python only (no Node or npm).

@pytest.mark.fast
def test_the_project_builds_with_hatchling():
    assert PYPROJECT["build-system"]["build-backend"] == "hatchling.build"
    assert any(requirement.startswith("hatchling") for requirement in PYPROJECT["build-system"]["requires"])

@pytest.mark.fast
def test_the_wheel_is_named_acquirium_gui():
    assert PYPROJECT["project"]["name"] == "acquirium-gui"

@pytest.mark.fast
def test_the_wheel_holds_the_acquirium_gui_package():
    assert PYPROJECT["tool"]["hatch"]["build"]["targets"]["wheel"]["packages"] == ["acquirium_gui"]

# The built page is generated and gitignored; hatchling leaves ignored files out unless they are named here
@pytest.mark.fast
def test_the_wheel_includes_the_built_page_although_git_ignores_it():
    wheel = PYPROJECT["tool"]["hatch"]["build"]["targets"]["wheel"]
    assert "acquirium_gui/web/**" in wheel["artifacts"]
    ignored = (BACKEND.parent / ".gitignore").read_text(encoding="utf-8").splitlines()
    assert "backend/acquirium_gui/web/" in ignored

@pytest.mark.fast
def test_acquirium_gui_command_runs_the_launcher():
    target = PYPROJECT["project"]["scripts"]["acquirium-gui"]
    assert target == "acquirium_gui.__main__:main"
    module, function = target.split(":")
    assert callable(getattr(importlib.import_module(module), function))

@pytest.mark.fast
def test_python_range_covers_3_12_to_3_14():
    assert PYPROJECT["project"]["requires-python"] == ">=3.12,<3.15"

# A namespace package (no __init__.py) imports but is fragile once installed next to other packages
@pytest.mark.fast
def test_acquirium_gui_is_a_regular_package():
    assert importlib.import_module("acquirium_gui").__file__ is not None
