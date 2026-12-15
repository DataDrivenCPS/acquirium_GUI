"""Reads the streams (measurement properties) Acquirium knows about: each one's newest reading and where it sits."""
from typing import Any

# Alias for the measurement node in the streams query; metadata columns are named after it
POINT = "point"
# Aliases for what a stream sits on (a piece of equipment, a pipe) and for the unit feeding that
HOST = "host"
UPSTREAM = "upstream"
# Attributes shown for each stream (its label is always part of Acquirium's metadata)
STREAM_ATTRIBUTES = ("quantity_kind", "unit", "data_source", "substance")
# Acquirium's flag on a raw channel: a stream that is stored but that the plant model says nothing about
RAW = "is_disconnected"

def live_streams(acq: Any) -> list[dict]:
    """Every registered stream with its attributes, its place in the plant and its newest reading, sorted by label.
    [] when there are none."""
    query = acq.query().measurement(alias=POINT).include(*STREAM_ATTRIBUTES, RAW)
    table = query.metadata()
    if table.is_empty():
        return []

    # limit=1 + order="desc" fetches only the newest row of each stream; cast_value="float" puts numeric
    # readings in value_numeric (dataframe() defaults to "str", which leaves them uncast)
    newest = query.dataframe(shape="narrow", limit=1, order="desc", cast_value="float")
    readings = {row["property_id"]: row for row in newest.to_dicts()}
    places = _places(acq)

    streams = [_stream(row, readings.get(row[POINT]), places.get(row[POINT]) or _place([], []))
               for row in table.to_dicts()]
    return sorted(streams, key=lambda s: (s["label"] or s["point"]).lower())

def _stream(row: dict, reading: dict | None, place: dict) -> dict:
    """One stream's JSON object for /streams: its metadata row, its place, and its newest reading (None if it has
    none yet)."""
    value = None
    if reading is not None:
        value = reading["value_numeric"] if reading["value_numeric"] is not None else reading["value_text"]
    return {
        "point": row[POINT],
        "label": row.get(f"{POINT}.label"),  # Acquirium drops the label column when no stream has one
        **{attr: row.get(f"{POINT}.{attr}") for attr in STREAM_ATTRIBUTES},
        "described": not row.get(f"{POINT}.{RAW}"),  # the flag is True on a raw channel and missing otherwise
        **place,
        "latest_time": reading["time"].isoformat() if reading is not None else None,
        "latest_value": value,
    }

def _places(acq: Any) -> dict[str, dict]:
    """Where each stream sits, by point; a stream the plant model does not place has no entry. Two graph queries,
    no readings fetched."""
    # context() walks from a stream to the entity it sits on; via="upstream" walks on to the unit feeding that
    hosts = acq.query().measurement(alias=POINT).context(alias=HOST).include("label", "type", "process")
    upstream = acq.query().measurement(alias=POINT).context(via="upstream", alias=UPSTREAM).include("process")
    host_rows = _by_point(hosts.metadata().to_dicts())
    upstream_rows = _by_point(upstream.metadata().to_dicts())
    return {point: _place(host_rows.get(point, []), upstream_rows.get(point, []))
            for point in host_rows.keys() | upstream_rows.keys()}

def _by_point(rows: list[dict]) -> dict[str, list[dict]]:
    """The rows of a metadata table grouped by their stream."""
    grouped: dict[str, list[dict]] = {}
    for row in rows:
        grouped.setdefault(row[POINT], []).append(row)
    return grouped

def _place(host_rows: list[dict], upstream_rows: list[dict]) -> dict:
    """The place of one stream. Acquirium gives a row per host, per type of that host and per process of it; the
    stream is filed under one host and one type, and keeps every process (a UV reactor that also does advanced
    oxidation has two). A sensor on a pipe has no process of its own: it watches the water leaving the unit that
    feeds the pipe, so it gets that unit's."""
    host = min(host_rows, key=_host_order) if host_rows else {}
    processes = _values(host_rows, f"{HOST}.process") or _values(upstream_rows, f"{UPSTREAM}.process")
    return {
        "host": host.get(HOST),
        "host_label": host.get(f"{HOST}.label"),
        "host_type": host.get(f"{HOST}.type"),
        "processes": processes,
    }

def _host_order(row: dict) -> tuple:
    """Sorts the host row to show first: a piece of equipment before its own connection point, and its WaTr class
    before the S223 class it also has (a pump is both watr:Pump and s223:Pump). Ties go by name, so that every
    poll gives the same answer."""
    kind = row.get(f"{HOST}.type") or ""
    rank = 2 if "ConnectionPoint" in kind else 0 if kind.startswith("watr:") else 1
    return rank, kind, row[HOST]

def _values(rows: list[dict], column: str) -> list[str]:
    """The different values of one column, sorted, without the empty ones."""
    return sorted({row[column] for row in rows if row.get(column) is not None})

def has_streams(acq: Any) -> bool:
    """Whether Acquirium has any measurement property at all; one graph query, no readings fetched."""
    return bool(acq.query().measurement().resolved_nodes(only_data_nodes=True))
