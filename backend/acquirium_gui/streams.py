"""Reads the streams (measurement properties) Acquirium knows about: each one's newest reading and where it sits."""
from typing import Any
from .flow import Flow, read_flow

# Alias for the measurement node in the streams query; metadata columns are named after it
POINT = "point"
# Aliases for what a stream sits on (a piece of equipment, a pipe) and for the unit feeding that
HOST = "host"
UPSTREAM = "upstream"
# The place of a stream the plant model does not place: a raw channel, or any stream of a plant with no model
NOWHERE = {"host": None, "host_label": None, "host_type": None, "processes": [], "flow_position": None}
# Attributes shown for each stream (its label is always part of Acquirium's metadata)
STREAM_ATTRIBUTES = ("quantity_kind", "unit", "data_source", "substance")
# Acquirium's flag on a raw channel: a stream that is stored but that the plant model says nothing about
RAW = "is_disconnected"
# The class every stream has in Acquirium; unlike the class of its property, it does not say what kind of signal it is
VIRTUAL_POINT = "VirtualPoint"

def live_streams(acq: Any, readings: bool = True) -> list[dict]:
    """Every registered stream with its attributes, its place in the plant and its newest reading, sorted by label.
    [] when there are none. With readings=False no reading is fetched and every stream has none: finding the newest
    reading of every stream takes Acquirium far longer than everything else here (seconds on a large plant), so
    the page asks for the list this way first and shows it while the readings are on their way."""
    query = acq.query().measurement(alias=POINT).include(*STREAM_ATTRIBUTES, RAW)
    table = query.metadata()
    if table.is_empty():
        return []

    newest = {}  # the newest reading of each stream, by point
    if readings:
        # limit=1 + order="desc" fetches only the newest row of each stream; "typed" reads numbers and text alike.
        # Fixes: the default reads only the numbers of a stream that is not declared as text, so a valve showed a
        # number from years ago instead of ON.
        frame = query.dataframe(shape="narrow", limit=1, order="desc", cast_value="float", value_mode="typed")
        # A point has a row for each stream it was ever recorded under (a renamed column): the newest one counts
        newest = {row["property_id"]: row for row in sorted(frame.to_dicts(), key=lambda row: row["time"])}
    places = _places(acq)
    property_types = _property_types(acq)

    streams = [_stream(row, newest.get(row[POINT]), places.get(row[POINT], NOWHERE),
                       property_types.get(row[POINT]))
               for row in table.to_dicts()]
    return sorted(streams, key=lambda s: (s["label"] or s["point"]).lower())

def _stream(row: dict, reading: dict | None, place: dict, property_type: str | None) -> dict:
    """One stream's JSON object for /streams: its metadata row, the class of its property, its place, and its
    newest reading (None if it has none yet)."""
    value = None
    if reading is not None:
        value = reading["value_numeric"] if reading["value_numeric"] is not None else reading["value_text"]
    return {
        "point": row[POINT],
        "label": row.get(f"{POINT}.label"),  # Acquirium drops the label column when no stream has one
        **{attr: row.get(f"{POINT}.{attr}") for attr in STREAM_ATTRIBUTES},
        "described": not row.get(f"{POINT}.{RAW}"),  # the flag is True on a raw channel and missing otherwise
        "property_type": property_type,
        **place,
        "latest_time": reading["time"].isoformat() if reading is not None else None,
        "latest_value": value,
    }

def _places(acq: Any) -> dict[str, dict]:
    """Where each stream sits, by point; a stream the plant model does not place has no entry. Graph queries only,
    no readings fetched: two for the streams' places and, when any stream has one, two for the plant's flow."""
    # context() walks from a stream to the entity it sits on; via="upstream" walks on to the unit feeding that place
    hosts = acq.query().measurement(alias=POINT).context(alias=HOST).include("label", "type", "process")
    upstream = acq.query().measurement(alias=POINT).context(via="upstream", alias=UPSTREAM)
    host_rows = _by_point(hosts.metadata().to_dicts())
    upstream_rows = _by_point(upstream.metadata().to_dicts())
    if not host_rows and not upstream_rows:
        return {}
    flow = read_flow(acq)
    return {point: _place(host_rows.get(point, []), upstream_rows.get(point, []), flow)
            for point in host_rows.keys() | upstream_rows.keys()}

def _by_point(rows: list[dict]) -> dict[str, list[dict]]:
    """The rows of a metadata table grouped by their stream."""
    grouped: dict[str, list[dict]] = {}
    for row in rows:
        grouped.setdefault(row[POINT], []).append(row)
    return grouped

def _place(host_rows: list[dict], upstream_rows: list[dict], flow: Flow) -> dict:
    """The place of one stream. Acquirium gives a row per host, per type of that host and per process of it; the
    stream is filed under one host and one type, and keeps every process (a UV reactor that also does advanced
    oxidation has two). A sensor on a pipe or a valve has no process of its own: it watches the water that left
    the nearest process upstream, so it gets that one's."""
    host = min(host_rows, key=_host_order) if host_rows else {}
    hosts = _values(host_rows, HOST)
    feeders = _values(upstream_rows, UPSTREAM)  # the units feeding the stream's place
    return {
        "host": host.get(HOST),
        "host_label": host.get(f"{HOST}.label"),
        "host_type": host.get(f"{HOST}.type"),
        "processes": _values(host_rows, f"{HOST}.process") or flow.stage(feeders or hosts),
        "flow_position": _flow_position(flow, hosts, feeders),
    }

def _flow_position(flow: Flow, hosts: list[str], feeders: list[str]) -> int | None:
    """How far along the plant a stream sits, in units from the inlet, so that streams sort in the order the water
    passes them: one step after the unit feeding its place or, for a place that nothing feeds, where its host is.
    None when the plant's flow does not reach it."""
    after = [flow.depth[unit] + 1 for unit in feeders if unit in flow.depth]
    at = [flow.depth[unit] for unit in hosts if unit in flow.depth]
    return max(after) if after else max(at) if at else None

def _host_order(row: dict) -> tuple:
    """Sorts the host row to show first: a piece of equipment before its own connection point, and its WaTr class
    before the S223 class it also has (a pump is both watr:Pump and s223:Pump). Ties go by name, so that every
    poll gives the same answer."""
    kind = row.get(f"{HOST}.type") or ""
    rank = 2 if "ConnectionPoint" in kind else 0 if kind.startswith("watr:") else 1
    return rank, kind, row[HOST]

def _property_types(acq: Any) -> dict[str, str]:
    """The class the plant model gives each stream's property, by point: a quantity that is observed, a status
    with a few named values, a command that is sent. A raw channel only has Acquirium's VirtualPoint class, so it
    has no entry. One graph query, no readings fetched."""
    rows = acq.query().measurement(alias=POINT).include("type").metadata().to_dicts()
    types = {}
    for point, point_rows in _by_point(rows).items():
        classes = [cls for cls in _values(point_rows, f"{POINT}.type") if not cls.endswith(VIRTUAL_POINT)]
        if classes:
            types[point] = min(classes, key=_class_order)
    return types

def _class_order(cls: str) -> tuple:
    """Sorts the class to show first when a property has several: the most telling one (a command before a status
    before a measured quantity before a plain property), then by name, so that every poll gives the same answer."""
    rank = next((i for i, word in enumerate(("Actuatable", "Enumerated", "Quantifiable")) if word in cls), 3)
    return rank, cls

def _values(rows: list[dict], column: str) -> list[str]:
    """The different values of one column, sorted, without the empty ones."""
    return sorted({row[column] for row in rows if row.get(column) is not None})

def has_streams(acq: Any) -> bool:
    """Whether Acquirium has any measurement property at all; one graph query, no readings fetched."""
    return bool(acq.query().measurement().resolved_nodes(only_data_nodes=True))
