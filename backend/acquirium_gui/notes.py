"""Reads the notes operators keep in text files, so that the page can show them beside the data."""
import logging
import re
from bisect import bisect_right
from datetime import datetime, timezone
from pathlib import Path
from .site import Site

logger = logging.getLogger(__name__)

# '6/27/2025 5:16:08 PM - text'; lines without a time go on with the note above them
ENTRY = re.compile(r"^(\d{1,2}/\d{1,2}/\d{4}) (\d{1,2}:\d{2}:\d{2} [AP]M) ?- ?(.*)$")
# '... - 2025.06.27-1627.txt': when the session of the control system began that a file belongs to
SESSION = re.compile(r"(\d{4})\.(\d\d)\.(\d\d)-(\d\d)(\d\d)")

# What was read of each file, by path, with the time and size it had: only a file that changed is read again
_files: dict[Path, tuple[tuple[float, int], list[tuple[datetime, str]]]] = {}

def _text(path: Path) -> str:
    raw = path.read_bytes()
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:  # written by an older Windows program
        return raw.decode("cp1252", errors="replace")

def parse(text: str) -> list[tuple[datetime, str]]:
    """The notes in the text of one file, as (time, text). The time is the plant's clock, kept as UTC like the
    readings are. A line without a time belongs to the note above it."""
    notes: list[tuple[datetime, str]] = []
    for line in text.replace("\r", "\n").split("\n"):
        line = line.strip()
        found = ENTRY.match(line)
        if found:
            time = datetime.strptime(f"{found[1]} {found[2]}", "%m/%d/%Y %I:%M:%S %p").replace(tzinfo=timezone.utc)
            notes.append((time, found[3].strip()))
        elif line and notes:
            time, said = notes[-1]
            notes[-1] = (time, f"{said}\n{line}" if said else line)
    return notes

def read_notes(site: Site) -> list[tuple[datetime, str]]:
    """Every note in the profile's folders, oldest first. A note that is in several files (a session's file and its
    copy) counts once. A folder that is not there is skipped, so a profile works on a computer without the logs."""
    found: dict[tuple[datetime, str], None] = {}
    for name in site.notes.folders:
        folder = site.path(name)
        if not folder.is_dir():
            logger.warning("No folder of operator notes at %s", folder)
            continue
        for path in folder.glob("*.txt"):
            stat = path.stat()
            stamp = (stat.st_mtime, stat.st_size)
            if _files.get(path, (None,))[0] != stamp:
                _files[path] = (stamp, parse(_text(path)))
            for note in _files[path][1]:
                if note[1]:
                    found[note] = None
    return sorted(found)

def shutdown_reasons(site: Site) -> list[tuple[datetime, str]]:
    """Why each session of the control system was stopped, as (when the session began, the reason), oldest first;
    '' where the operator gave none."""
    folder = site.path(site.notes.shutdowns) if site.notes.shutdowns else None
    if folder is None or not folder.is_dir():
        return []
    reasons = []
    for path in folder.glob("*.txt"):
        found = SESSION.search(path.name)
        if found:
            began = datetime(*(int(part) for part in found.groups()), tzinfo=timezone.utc)
            reasons.append((began, " ".join(_text(path).split())))
    return sorted(reasons)

def reason_at(reasons: list[tuple[datetime, str]], time: datetime) -> str:
    """The reason given for stopping the session that was running at `time`; '' for none."""
    index = bisect_right(reasons, time, key=lambda reason: reason[0]) - 1
    return reasons[index][1] if index >= 0 else ""
