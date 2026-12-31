from datetime import datetime, timezone
import pytest
from acquirium_gui.notes import parse, read_notes, reason_at, shutdown_reasons
from acquirium_gui.site import load_site

DEGREES = f"5 {chr(176)}C"  # one byte in the old Windows encoding, and not valid UTF-8 there

def utc(*parts):
    return datetime(*parts, tzinfo=timezone.utc)

# Asserts that a note keeps the lines without a time under it, whatever the line ends are
@pytest.mark.fast
def test_parse():
    text = "stray\r\n9/1/2026 1:05:09 PM - started\rsecond line\r\n\r\n9/2/2026 12:00:00 AM - midnight"
    assert parse(text) == [(utc(2026, 9, 1, 13, 5, 9), "started\nsecond line"), (utc(2026, 9, 2), "midnight")]

@pytest.fixture
def plant_site(tmp_path):
    for folder in ("a", "b", "stops"):
        (tmp_path / folder).mkdir()
    (tmp_path / "a" / "one.txt").write_text("9/1/2026 1:00:00 PM - same\n")
    (tmp_path / "b" / "copy.txt").write_bytes(f"9/1/2026 1:00:00 PM - same\n8/1/2026 1:00:00 PM - {DEGREES}\n".encode("cp1252"))
    (tmp_path / "stops" / "SCADA v1 - 2026.09.01-0830.txt").write_text("Emergency\nshutdown")
    (tmp_path / "stops" / "SCADA v1 - 2026.09.03-0900.txt").write_text("")
    (tmp_path / "site.toml").write_text('[notes]\nfolders = ["a", "b", "missing"]\nshutdowns = "stops"\n')
    return load_site(tmp_path / "site.toml")

# Asserts that notes come from every folder in order, once each, also from an old encoding and without a missing folder
@pytest.mark.fast
def test_read_notes(plant_site):
    assert read_notes(plant_site) == [(utc(2026, 8, 1, 13), DEGREES), (utc(2026, 9, 1, 13), "same")]

# Asserts that a file that has grown since it was last read is read again
@pytest.mark.fast
def test_read_notes_follows_the_files(plant_site):
    read_notes(plant_site)
    plant_site.path("a").joinpath("one.txt").write_text("9/1/2026 1:00:00 PM - same\n9/5/2026 1:00:00 PM - new\n")
    assert read_notes(plant_site)[-1] == (utc(2026, 9, 5, 13), "new")

# Asserts that a reason belongs to the session that was running, and that a session without one gives ''
@pytest.mark.fast
def test_shutdown_reasons(plant_site):
    reasons = shutdown_reasons(plant_site)
    assert reason_at(reasons, utc(2026, 9, 2)) == "Emergency shutdown"
    assert reason_at(reasons, utc(2026, 9, 4)) == "" == reason_at(reasons, utc(2026, 1, 1))
