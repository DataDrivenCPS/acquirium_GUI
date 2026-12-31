"""A small plant kept in memory: stands in for Acquirium's timeseries route and for its client in the tests of the
site profile, the events, the lab results and the export."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import pyarrow as pa
from acquirium_gui.series import EPOCH
from acquirium_gui.site import Site

T0 = datetime(2026, 9, 1, tzinfo=timezone.utc)

def at(hours=0.0):
    return T0 + timedelta(hours=hours)

def every_minute(start, end, value):
    """Readings a minute apart from start to end (hours after T0); value is one, or a function of the hour."""
    count = round((end - start) * 60)
    return [(at(start + i / 60), value(start + i / 60) if callable(value) else value) for i in range(count)]

AGGREGATES = {"mean": lambda values: sum(values) / len(values), "sum": sum, "min": min, "max": max, "count": lambda values: float(len(values)),
              "first": lambda values: values[0], "last": lambda values: values[-1]}

class Plant:
    """readings: the rows of each stream by its name in the control system, oldest first."""

    def __init__(self, readings):
        self.readings = {f"urn:{name}": rows for name, rows in readings.items()}
        self.acq = SimpleNamespace(address="http://plant", client=SimpleNamespace(node_uri=lambda point: point, compact_uri=lambda uri: uri))
        self.requests = []

    def post(self, address, body):
        """Acquirium's POST /timeseries, in place of timeseries._post: what the reading code asks for is worked out from
        the readings, so the tests run all of that code."""
        self.requests.append(body)
        rows = [(time, uri, value) for uri in body["uris"] for time, value in self.rows(uri, body)]
        return pa.table({
            "ts": pa.array([time for time, _, _ in rows], type=pa.timestamp("ns", tz="UTC")),
            "uri": pa.array([uri for _, uri, _ in rows], type=pa.string()),
            "number": pa.array([value if isinstance(value, float) else None for _, _, value in rows], type=pa.float64()),
            "text": pa.array([value if isinstance(value, str) else None for _, _, value in rows], type=pa.string()),
        })

    def rows(self, uri, body):
        kind = {"text": str, "typed": (str, float)}.get(body["value_mode"], float)
        first, last = (datetime.fromisoformat(body[edge]) if edge in body else None for edge in ("start", "end"))
        rows = [(time, value) for time, value in self.readings.get(uri, [])
                if isinstance(value, kind) and (first is None or time >= first) and (last is None or time < last)]
        reduce = body.get("reduce", {})
        if reduce.get("kind") == "resample":
            assert reduce["label"] == "left"
            size = timedelta(seconds=int(reduce["every"][:-1]))
            buckets = {}
            for time, value in rows:
                buckets.setdefault(time - (time - EPOCH) % size, []).append(value)
            rows = [(time, AGGREGATES[reduce["agg"]](values)) for time, values in sorted(buckets.items())]
        elif reduce.get("kind") == "changes":
            rows = [row for before, row in zip([(None, None), *rows], rows) if row[1] != before[1]]
        if body["order"] == "desc":
            rows = rows[::-1]
        return rows[:body.get("limit")]

def stream(name, **fields):
    """One stream as site.named() gives it."""
    return {"point": f"urn:{name}", "label": name, "model_label": name, "signal": name, "aliases": [name], "unit": None,
            "unit_name": None, "location": None, "number": None, "parameter": None, "lab": False, "hidden": False,
            "described": True, "data_source": None, **fields}

def site(**tables):
    return Site.model_validate(tables)
