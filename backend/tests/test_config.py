from acquirium_gui.config import ConfigError, load_config
from config_stubs import BAD, LOCAL
import pytest
from pathlib import Path

@pytest.fixture
def write_toml(tmp_path):
    """Returns a helper that writes toml text and returns the file path."""
    def _write(text, name="acquirium.toml"):
        p = tmp_path / name
        p.write_text(text)
        return p
    return _write

@pytest.fixture
def write_toml_cwd(tmp_path, monkeypatch):
    """Writes a toml into the cwd (a temp dir) and returns its relative name."""
    monkeypatch.chdir(tmp_path)
    def _write(text, name="acquirium.toml"):
        (tmp_path / name).write_text(text)
        return Path(name)              
    return _write

@pytest.fixture
def write_txt(tmp_path):
    """Writes text to a file in the temp dir and returns its absolute path."""
    def _write(text, name="acquirium.txt"):
        p = (tmp_path / name).resolve()
        p.write_text(text)
        return p
    return _write

# Asserts that a config given by an absolute path loads
@pytest.mark.fast
def test_load_config_absolute(write_toml):
    path = write_toml(LOCAL)
    config_dict = load_config(path)
    assert config_dict is not None
    assert config_dict['path'] == path

# Asserts that a config given by a path relative to the working directory loads
@pytest.mark.fast
def test_load_config_relative(write_toml_cwd):
    path = write_toml_cwd(LOCAL)
    config_dict = load_config(path)
    assert config_dict is not None
    assert config_dict['path'] == path

# Asserts that a config path that does not exist is a ConfigError naming the path
@pytest.mark.fast
def test_load_config_absolute_error(write_toml):
    path = Path("FakeDirectory/FakeDirectory/missing.toml")
    with pytest.raises(ConfigError, match="The config file specified does not exist.") as excinfo:
        load_config(path)
    assert str(path) in str(excinfo.value)  # the message names the path as given

# Asserts that a relative config path that does not exist is a ConfigError
@pytest.mark.fast
def test_load_config_relative_error(write_toml_cwd):
    path = Path("missing.toml")
    with pytest.raises(ConfigError, match="The config file specified does not exist."):
        load_config(path)

# Asserts that a file that is not .toml is a ConfigError
@pytest.mark.fast
def test_load_config_non_toml(write_txt):
    path = write_txt(LOCAL)
    with pytest.raises(ConfigError, match="The config file must be a .toml file."):
        load_config(path)

# Asserts that a TOML file with syntax errors is a ConfigError
@pytest.mark.fast
def test_load_config_error(write_toml):
    path = write_toml(BAD)
    with pytest.raises(ConfigError, match="The config file cannot be read by the TOML parser. Please fix any syntax errors and retry."):
        load_config(path)

    