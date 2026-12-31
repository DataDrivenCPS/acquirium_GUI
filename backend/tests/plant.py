"""A small plant kept in memory: stands in for Acquirium's timeseries route and for its client in the tests of the
site profile, the events, the lab results and the export."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from acquirium_gui.series import EPOCH
from acquirium_gui.site import Site

T0 = datetime(2026, 9, 1, tzinfo=timezone.utc)

def at(hours=0.0):
    return T0 + timedelta(hours=hours)

def every_minute(start, end, value):
    """Readings a minute apart from start to end (hours after T0); value is one, or a function of the hour."""
    count = round((end - start) * 60)
    return [(at(start + i / 60), value(start + i / 60) if callable(value) else value) for i in range(count)]

class Plant:
    """readings: the rows of each stream by its name in the control system, oldest first."""

    def __init__(self, readings):
        self.readings = {f"urn:{name}": rows for name, rows in readings.items()}
        self.acq = SimpleNamespace(address="http://plant", client=SimpleNamespace(node_uri=lambda point: point, compact_uri=lambda uri: uri))

    def read(self, address, uri, start=None, end=None, limit=None, order="asc", value_mode="default", every=None,
             aggregate="mean", changes_only=None):
        rows = [(time, value) for time, value in self.readings.get(uri, [])
                if (start is None or time >= datetime.fromisoformat(start)) and (end is None or time < datetime.fromisoformat(end))]
        wanted = str if value_mode == "text" else float
        rows = [(time, value) for time, value in rows if isinstance(value, wanted)]
        if every:
            size = timedelta(seconds=int(every[:-1]))
            buckets = {}
            for time, value in rows:
                buckets.setdefault(time - (time - EPOCH) % size, []).append(value)
            fold = {"mean": lambda values: sum(values) / len(values), "min": min, "max": max, "count": len}[aggregate]
            rows = [(time, fold(values)) for time, values in sorted(buckets.items())]
        if changes_only:
            rows = [row for before, row in zip([(None, None), *rows], rows) if row[1] != before[1]]
        if order == "desc":
            rows = rows[::-1]
        return rows[:limit]

def stream(name, **fields):
    """One stream as site.named() gives it."""
    return {"point": f"urn:{name}", "label": name, "model_label": name, "signal": name, "aliases": [name], "unit": None,
            "unit_name": None, "location": None, "number": None, "parameter": None, "lab": False, "hidden": False,
            "described": True, "data_source": None, **fields}

def site(**tables):
    return Site.model_validate(tables)
