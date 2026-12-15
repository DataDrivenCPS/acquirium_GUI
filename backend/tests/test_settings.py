import json
import pytest
from pydantic import ValidationError
from pydantic import BaseModel, Field
import acquirium_gui.settings as settings_module
from acquirium_gui.settings import DEFAULTS, SETTINGS_FILE, Settings, limits, load, save

# Asserts that the defaults are the values the constants had before they became settings
@pytest.mark.fast
def test_defaults():
    assert DEFAULTS.resolution.min_score == 0.4
    assert DEFAULTS.resolution.margin == 0.1
    assert DEFAULTS.resolution.candidate_count == 5
    assert DEFAULTS.results.max_rows == 1000
    assert DEFAULTS.refresh.seconds == 60

# Asserts that saved settings load back unchanged
@pytest.mark.fast
def test_save_then_load_round_trips(tmp_path):
    path = tmp_path / "settings.json"
    changed = Settings.model_validate({"resolution": {"min_score": 0.7, "margin": 0.2, "candidate_count": 8},
                                       "results": {"max_rows": 50}, "refresh": {"seconds": 30}})
    save(changed, path)
    assert load(path) == changed

# Asserts that a missing file gives the defaults and does not create the file
@pytest.mark.fast
def test_missing_file_loads_defaults(tmp_path):
    path = tmp_path / "settings.json"
    assert load(path) == DEFAULTS
    assert not path.exists()

# Asserts that a file that is not JSON, or holds invalid values, gives the defaults instead of crashing the server
@pytest.mark.fast
@pytest.mark.parametrize("text", ["{not json", "[]", '{"resolution": {"min_score": 5}}', '{"unknown": 1}'])
def test_bad_file_loads_defaults(tmp_path, text):
    path = tmp_path / "settings.json"
    path.write_text(text)
    assert load(path) == DEFAULTS

# Asserts that a file missing some settings keeps the others and fills the gaps with defaults
@pytest.mark.fast
def test_partial_file_fills_defaults(tmp_path):
    path = tmp_path / "settings.json"
    path.write_text(json.dumps({"results": {"max_rows": 10}}))
    loaded = load(path)
    assert loaded.results.max_rows == 10
    assert loaded.resolution == DEFAULTS.resolution
    assert loaded.refresh == DEFAULTS.refresh  # so a file saved before a setting existed still loads

# Asserts that values outside their range are rejected
@pytest.mark.fast
@pytest.mark.parametrize("group,name,value", [
    ("resolution", "min_score", -0.1), ("resolution", "min_score", 1.1),
    ("resolution", "margin", 2), ("resolution", "candidate_count", 1),
    ("resolution", "candidate_count", 21), ("results", "max_rows", 0), ("results", "max_rows", 100001),
    ("refresh", "seconds", 0), ("refresh", "seconds", 3601), ("refresh", "seconds", 2.5),
])
def test_out_of_range_is_rejected(group, name, value):
    with pytest.raises(ValidationError):
        Settings.model_validate({group: {name: value}})

# Asserts that a failed save leaves the previous file intact and no temporary file behind
@pytest.mark.fast
def test_save_is_atomic(tmp_path, monkeypatch):
    path = tmp_path / "settings.json"
    save(DEFAULTS, path)
    before = path.read_text()
    monkeypatch.setattr("acquirium_gui.settings.os.replace", lambda *a: (_ for _ in ()).throw(OSError("disk")))
    with pytest.raises(OSError):
        save(Settings.model_validate({"results": {"max_rows": 5}}), path)
    assert path.read_text() == before
    assert [p.name for p in tmp_path.iterdir()] == ["settings.json"]

# Asserts that the ranges the UI shows come from the same model that validates them
@pytest.mark.fast
def test_limits_describe_every_setting():
    assert limits() == {
        "resolution": {"min_score": {"min": 0, "max": 1}, "margin": {"min": 0, "max": 1}, "candidate_count": {"min": 2, "max": 20}},
        "results": {"max_rows": {"min": 1, "max": 100000}},
        "refresh": {"seconds": {"min": 1, "max": 3600}},
    }

# Asserts that a setting without a lower or upper bound does not break the limits the UI asks for
@pytest.mark.fast
def test_limits_tolerate_unbounded_fields(monkeypatch):
    class Group(BaseModel):
        free: int = 3
        half: int = Field(default=1, ge=0)
    class Everything(BaseModel):
        group: Group = Group()
    monkeypatch.setattr(settings_module, "Settings", Everything)
    assert limits() == {"group": {"free": {"min": None, "max": None}, "half": {"min": 0, "max": None}}}

# Asserts that the settings file is found next to the backend code, wherever the server was started from
@pytest.mark.fast
def test_settings_file_does_not_depend_on_working_directory():
    assert SETTINGS_FILE.is_absolute()
    assert SETTINGS_FILE.parent.name == "backend"
    assert SETTINGS_FILE.name == "settings.json"

# Asserts that a bad file is moved aside to settings.json.bak (so the next save cannot destroy it) and the defaults load
@pytest.mark.fast
@pytest.mark.parametrize("text", ["{not json", '{"resolution": {"min_score": 5}}', '{"unknown": 1}'])
def test_bad_file_is_kept_as_backup(tmp_path, text):
    path = tmp_path / "settings.json"
    path.write_text(text)
    assert load(path) == DEFAULTS
    assert not path.exists()
    assert (tmp_path / "settings.json.bak").read_text() == text
