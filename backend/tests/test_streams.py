from datetime import datetime, timezone
from types import SimpleNamespace
import polars as pl
import pytest
from acquirium_gui.streams import has_streams, live_streams
from fakes import STREAM_KEYS

T1 = datetime(2026, 10, 11, 19, 52, 41, tzinfo=timezone.utc)

class FakeStreamQuery:
    """Stands in for one acq.query(). metadata() answers with the table of the node the query ends on: the
    streams themselves, or what context() walked to (their hosts, or the units upstream of them)."""

    def __init__(self, tables, latest):
        self.tables = tables
        self.latest = latest
        self.node = "point"
        self.calls = []

    def measurement(self, **kwargs):
        self.calls.append(("measurement", kwargs))
        return self

    def context(self, **kwargs):
        self.calls.append(("context", kwargs))
        self.node = kwargs["alias"]
        return self

    def entity(self, cls, **kwargs):  # the flow queries (see flow.py) start from the plant's units
        self.calls.append(("entity", kwargs))
        self.node = kwargs["alias"]
        return self

    def related(self, cls, **kwargs):
        self.calls.append(("related", kwargs))
        self.node = kwargs["alias"]
        return self

    def include(self, *names):
        self.calls.append(("include", names))
        if names == ("type",):  # the query that asks only for the classes of the streams has a table of its own
            self.node = "types"
        return self

    def metadata(self):
        return self.tables[self.node]

    def dataframe(self, **kwargs):
        self.calls.append(("dataframe", kwargs))
        return self.latest

# What Acquirium answers when no stream sits on anything, and when no stream has a reading yet
NOWHERE = pl.DataFrame({"point": []})
NO_READINGS = pl.DataFrame({"property_id": [], "time": [], "value_numeric": [], "value_text": []})
# What it answers to the flow queries when the plant model has no topology
NO_LINKS = pl.DataFrame({"feeder": []})
NO_UNITS = pl.DataFrame({"node": []})

class FakeAcquirium:
    """Stands in for the Acquirium client: a new query per acq.query(), all of them kept in `queries`."""

    def __init__(self, metadata, latest=NO_READINGS, hosts=NOWHERE, upstream=NOWHERE, types=NOWHERE, fed=NO_LINKS, node=NO_UNITS):
        self.tables = {"point": metadata, "host": hosts, "upstream": upstream, "types": types, "fed": fed, "node": node}
        self.latest = latest
        self.queries = []

    def query(self):
        self.queries.append(FakeStreamQuery(self.tables, self.latest))
        return self.queries[-1]

def by_point(streams):
    return {stream["point"]: stream for stream in streams}

# Metadata in the shape Acquirium 0.4.1 returns for measurement(alias="point").include(...). is_disconnected is
# True on a raw channel and null on a stream the plant model describes.
METADATA = pl.DataFrame({
    "point": ["ns1:cpu_percent", "ns1:pump_state", "ns1:spare"],
    "point.label": ["CPU usage", "Pump state", None],
    "point.quantity_kind": ["quantitykind:DimensionlessRatio", None, None],
    "point.unit": ["unit:PERCENT", None, None],
    "point.data_source": [None, "SCADA", None],
    "point.substance": [None, None, None],
    "point.is_disconnected": [True, None, None],
})
# Newest reading per stream, in the shape of Query.dataframe(shape="narrow") in Acquirium 0.4.1, which names
# the stream identifier column property_id
LATEST = pl.DataFrame({
    "data_alias": ["point__CPU usage", "point__Pump state"],
    "property_id": ["ns1:cpu_percent", "ns1:pump_state"],
    "time": [T1, T1],
    "value_numeric": [15.5, None],
    "value_text": [None, "running"],
})
# What a stream that sits on nothing has for its place
NO_PLACE = {"host": None, "host_label": None, "host_type": None, "processes": [], "flow_position": None}

# Four streams of a plant: one on a pump's outlet, one on a UV reactor, one on a pipe, and a raw channel
PLANT = pl.DataFrame({
    "point": ["ns1:feed_pressure", "ns1:uv_current", "ns1:toc", "acq:raw"],
    "point.label": ["Feed pressure", "UV current", "TOC", "DP2-Start/Stop"],
    "point.substance": [None, None, "watr:Constituent-OrganicCarbon", None],
    "point.is_disconnected": [None, None, None, True],
})
# What each stream sits on, in the shape Acquirium 0.4.1 returns for
# measurement(alias="point").context(alias="host").include("label", "type", "process"): one row per host, per type
# of that host and per process of that host. The raw channel sits on nothing, so it has no row.
HOSTS = pl.DataFrame({
    "point": ["ns1:feed_pressure", "ns1:feed_pressure", "ns1:feed_pressure",
              "ns1:uv_current", "ns1:uv_current", "ns1:toc", "ns1:toc"],
    "host": ["ns1:feed-pump-out", "ns1:feed-pump", "ns1:feed-pump",
             "ns1:lpuv-1", "ns1:lpuv-1", "ns1:pipe-7", "ns1:pipe-7"],
    "host.label": ["feed pump out", "UF feed pump", "UF feed pump", "LPUV 1", "LPUV 1", None, None],
    "host.type": ["s223:OutletConnectionPoint", "s223:Pump", "watr:Pump",
                  "watr:UltravioletLightUnit", "watr:UltravioletLightUnit", "s223:Pipe", "s223:Connection"],
    "host.process": [None, None, None, "watr:Process-UVIrradiation", "watr:Process-AdvancedOxidation", None, None],
})
# The unit feeding each stream's place, in the shape of ...context(via="upstream", alias="upstream"): the pump
# feeds its own outlet, a valve feeds the pipe the TOC sensor is on, and a GAC column feeds the UV reactor
UPSTREAM = pl.DataFrame({
    "point": ["ns1:toc", "ns1:uv_current", "ns1:feed_pressure"],
    "upstream": ["ns1:valve-3", "ns1:gac-1", "ns1:feed-pump"],
})
# The plant's flow, in the shapes flow.read_flow asks for: each unit with a unit it feeds, and each unit's process.
# tank -> pump -> ozone generator -> valve -> (the TOC sensor's pipe) -> GAC column -> UV reactor
LINKS = pl.DataFrame({
    "feeder": ["ns1:feed-tank", "ns1:feed-pump", "ns1:ozone-generator", "ns1:valve-3", "ns1:gac-1"],
    "fed": ["ns1:feed-pump", "ns1:ozone-generator", "ns1:valve-3", "ns1:gac-1", "ns1:lpuv-1"],
})
UNITS = pl.DataFrame({
    "node": ["ns1:feed-tank", "ns1:feed-pump", "ns1:ozone-generator", "ns1:valve-3", "ns1:gac-1", "ns1:lpuv-1"],
    "node.process": [None, None, "watr:Process-Ozonation", None, "watr:Process-GACFiltration", "watr:Process-UVIrradiation"],
})
PLANT_FLOW = {"hosts": HOSTS, "upstream": UPSTREAM, "fed": LINKS, "node": UNITS}

# Asserts that each stream joins its metadata with its newest reading, sorted by label
@pytest.mark.fast
def test_live_streams_joins_metadata_and_latest_reading():
    streams = live_streams(FakeAcquirium(METADATA, LATEST))
    assert streams == [
        {"point": "ns1:cpu_percent", "label": "CPU usage", "quantity_kind": "quantitykind:DimensionlessRatio",
         "unit": "unit:PERCENT", "data_source": None, "substance": None, "described": False, "property_type": None, **NO_PLACE,
         "latest_time": T1.isoformat(), "latest_value": 15.5},
        # no label sorts by its point name; no readings yet means no latest value
        {"point": "ns1:spare", "label": None, "quantity_kind": None,
         "unit": None, "data_source": None, "substance": None, "described": True, "property_type": None, **NO_PLACE,
         "latest_time": None, "latest_value": None},
        {"point": "ns1:pump_state", "label": "Pump state", "quantity_kind": None,
         "unit": None, "data_source": "SCADA", "substance": None, "described": True, "property_type": None, **NO_PLACE,
         "latest_time": T1.isoformat(), "latest_value": "running"},
    ]
    assert all(stream.keys() == STREAM_KEYS for stream in streams)

# Asserts that one query asks for every stream's attributes and only its newest reading, two more ask where
# the streams sit (their hosts, and the units feeding their places), two read the plant's flow, and one asks for
# the streams' classes
@pytest.mark.fast
def test_live_streams_query_shape():
    acq = FakeAcquirium(PLANT, LATEST, **PLANT_FLOW)
    live_streams(acq)
    assert [query.calls for query in acq.queries] == [
        [("measurement", {"alias": "point"}),
         ("include", ("quantity_kind", "unit", "data_source", "substance", "is_disconnected")),
         ("dataframe", {"shape": "narrow", "limit": 1, "order": "desc", "cast_value": "float", "value_mode": "typed"})],
        [("measurement", {"alias": "point"}),
         ("context", {"alias": "host"}),
         ("include", ("label", "type", "process"))],
        [("measurement", {"alias": "point"}),
         ("context", {"via": "upstream", "alias": "upstream"})],
        [("entity", {"alias": "feeder"}),
         ("related", {"frm": "feeder", "direction": "downstream", "max_depth": 1, "alias": "fed"})],
        [("entity", {"alias": "node"}),
         ("include", ("process",))],
        [("measurement", {"alias": "point"}),
         ("include", ("type",))],
    ]

# Asserts that the plant's flow is not read when no stream sits anywhere (there is nothing to place)
@pytest.mark.fast
def test_live_streams_skips_the_flow_when_no_stream_is_placed():
    acq = FakeAcquirium(METADATA, LATEST)
    live_streams(acq)
    assert not any(name in ("entity", "related") for query in acq.queries for name, _ in query.calls)

# Asserts that with no streams registered nothing more is asked or fetched and the list is empty
@pytest.mark.fast
def test_live_streams_empty():
    acq = FakeAcquirium(pl.DataFrame({"point": []}))
    assert live_streams(acq) == []
    assert len(acq.queries) == 1
    assert all(name != "dataframe" for name, _ in acq.queries[0].calls)

# Asserts that the list can be read without the newest readings, the part that takes Acquirium longest: none are
# fetched, every stream has no reading, and the rest of each stream is as in the full list
@pytest.mark.fast
def test_live_streams_without_readings_fetches_none():
    acq = FakeAcquirium(METADATA, LATEST)
    quick = by_point(live_streams(acq, readings=False))
    full = by_point(live_streams(FakeAcquirium(METADATA, LATEST)))
    assert all(name != "dataframe" for query in acq.queries for name, _ in query.calls)
    assert quick == {point: {**stream, "latest_time": None, "latest_value": None} for point, stream in full.items()}
    assert full["ns1:cpu_percent"]["latest_value"] == 15.5  # the full list does have readings

# Asserts that a point whose column was renamed, which has a newest reading under each name, shows the later one
@pytest.mark.fast
def test_live_streams_of_a_renamed_column_shows_its_latest_name():
    latest = pl.DataFrame({
        "property_id": ["ns1:pump_state"] * 2, "time": [T1, T1.replace(year=2023)],
        "value_numeric": [None, 7.0], "value_text": ["running", None],
    })
    assert by_point(live_streams(FakeAcquirium(METADATA, latest)))["ns1:pump_state"]["latest_value"] == "running"

# Asserts that a stream is filed under one host: the equipment rather than its connection point, with the WaTr
# class rather than the S223 class the same equipment also has
@pytest.mark.fast
def test_live_streams_picks_one_host_per_stream():
    streams = by_point(live_streams(FakeAcquirium(PLANT, **PLANT_FLOW)))
    pressure = streams["ns1:feed_pressure"]
    assert (pressure["host"], pressure["host_label"], pressure["host_type"]) == ("ns1:feed-pump", "UF feed pump", "watr:Pump")
    # two classes of the same rank: the first by name, so the answer is the same on every poll
    toc = streams["ns1:toc"]
    assert (toc["host"], toc["host_label"], toc["host_type"]) == ("ns1:pipe-7", None, "s223:Connection")

# Asserts that a stream gets every process of its host, and when its host has none, the nearest process upstream
# of its place, however many units away (a sensor on a pipe watches the water that left that process)
@pytest.mark.fast
def test_live_streams_processes_come_from_the_host_or_the_nearest_process_upstream():
    streams = by_point(live_streams(FakeAcquirium(PLANT, **PLANT_FLOW)))
    assert streams["ns1:uv_current"]["processes"] == ["watr:Process-AdvancedOxidation", "watr:Process-UVIrradiation"]
    assert streams["ns1:toc"]["processes"] == ["watr:Process-Ozonation"]  # two units up: the valve has none
    assert streams["ns1:feed_pressure"]["processes"] == []  # nothing before the pump has a process

# Asserts that a stream's position is one step after the unit feeding its place, counted from the plant inlet, so
# streams sort along the flow; a stream nothing feeds is at its own host, and a raw channel has no position
@pytest.mark.fast
def test_live_streams_flow_position_counts_units_from_the_inlet():
    streams = by_point(live_streams(FakeAcquirium(PLANT, **PLANT_FLOW)))
    assert streams["ns1:feed_pressure"]["flow_position"] == 2  # after the pump, which is 1 from the tank
    assert streams["ns1:toc"]["flow_position"] == 4  # after the valve
    assert streams["ns1:uv_current"]["flow_position"] == 5  # after the GAC column
    assert streams["acq:raw"]["flow_position"] is None
    tank_level = pl.DataFrame({"point": ["ns1:level"], "host": ["ns1:feed-tank"], "host.label": ["Feed tank"],
                               "host.type": ["watr:Tank"], "host.process": [None]})
    alone = live_streams(FakeAcquirium(pl.DataFrame({"point": ["ns1:level"]}), hosts=tank_level, fed=LINKS, node=UNITS))
    assert alone[0]["flow_position"] == 0

# Asserts that a raw channel is flagged as not described and sits nowhere, and that a substance is passed on
@pytest.mark.fast
def test_live_streams_flags_raw_channels():
    streams = by_point(live_streams(FakeAcquirium(PLANT, **PLANT_FLOW)))
    raw = streams["acq:raw"]
    assert raw["described"] is False
    assert {key: raw[key] for key in NO_PLACE} == NO_PLACE
    assert streams["ns1:toc"]["described"] is True
    assert streams["ns1:toc"]["substance"] == "watr:Constituent-OrganicCarbon"

# The classes of each stream, in the shape Acquirium 0.4.1 returns for measurement(alias="point").include("type"):
# one row per class. Every stream is an acq:VirtualPoint; one the plant model describes has the class of its
# property too.
TYPES = pl.DataFrame({
    "point": ["ns1:feed_pressure", "ns1:feed_pressure", "ns1:uv_current", "ns1:uv_current", "ns1:uv_current",
              "ns1:toc", "acq:raw"],
    "point.type": ["acq:VirtualPoint", "s223:QuantifiableObservableProperty",
                   "s223:Property", "s223:EnumeratedObservableProperty", "acq:VirtualPoint",
                   "s223:QuantifiableActuatableProperty", "acq:VirtualPoint"],
})

# Asserts that a stream gets the class of its property (the most telling one when it has several), and none when
# all it has is the VirtualPoint class every stream has
@pytest.mark.fast
def test_live_streams_property_type_is_the_class_the_plant_model_gives():
    streams = by_point(live_streams(FakeAcquirium(PLANT, types=TYPES, **PLANT_FLOW)))
    assert streams["ns1:feed_pressure"]["property_type"] == "s223:QuantifiableObservableProperty"
    assert streams["ns1:uv_current"]["property_type"] == "s223:EnumeratedObservableProperty"
    assert streams["ns1:toc"]["property_type"] == "s223:QuantifiableActuatableProperty"
    assert streams["acq:raw"]["property_type"] is None

# Asserts that has_streams is a cheap check on whether any measurement point exists
@pytest.mark.fast
@pytest.mark.parametrize("points, expected", [([], False), (["urn:host:x:cpu_percent"], True)])
def test_has_streams(points, expected):
    calls = []
    query = SimpleNamespace(
        measurement=lambda: query,
        resolved_nodes=lambda **kwargs: calls.append(kwargs) or points,
    )
    assert has_streams(SimpleNamespace(query=lambda: query)) is expected
    assert calls == [{"only_data_nodes": True}]
