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

    def include(self, *names):
        self.calls.append(("include", names))
        return self

    def metadata(self):
        return self.tables[self.node]

    def dataframe(self, **kwargs):
        self.calls.append(("dataframe", kwargs))
        return self.latest

# What Acquirium answers when no stream sits on anything, and when no stream has a reading yet
NOWHERE = pl.DataFrame({"point": []})
NO_READINGS = pl.DataFrame({"property_id": [], "time": [], "value_numeric": [], "value_text": []})

class FakeAcquirium:
    """Stands in for the Acquirium client: a new query per acq.query(), all of them kept in `queries`."""

    def __init__(self, metadata, latest=NO_READINGS, hosts=NOWHERE, upstream=NOWHERE):
        self.tables = {"point": metadata, "host": hosts, "upstream": upstream}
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
NO_PLACE = {"host": None, "host_label": None, "host_type": None, "processes": []}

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
# The unit feeding each stream's host, in the shape of ...context(via="upstream", alias="upstream").include("process")
UPSTREAM = pl.DataFrame({
    "point": ["ns1:toc", "ns1:uv_current", "ns1:feed_pressure"],
    "upstream": ["ns1:ozone-generator", "ns1:gac-1", "ns1:feed-tank"],
    "upstream.process": ["watr:Process-Ozonation", "watr:Process-GACFiltration", None],
})

# Asserts that each stream joins its metadata with its newest reading, sorted by label
@pytest.mark.fast
def test_live_streams_joins_metadata_and_latest_reading():
    streams = live_streams(FakeAcquirium(METADATA, LATEST))
    assert streams == [
        {"point": "ns1:cpu_percent", "label": "CPU usage", "quantity_kind": "quantitykind:DimensionlessRatio",
         "unit": "unit:PERCENT", "data_source": None, "substance": None, "described": False, **NO_PLACE,
         "latest_time": T1.isoformat(), "latest_value": 15.5},
        # no label sorts by its point name; no readings yet means no latest value
        {"point": "ns1:spare", "label": None, "quantity_kind": None,
         "unit": None, "data_source": None, "substance": None, "described": True, **NO_PLACE,
         "latest_time": None, "latest_value": None},
        {"point": "ns1:pump_state", "label": "Pump state", "quantity_kind": None,
         "unit": None, "data_source": "SCADA", "substance": None, "described": True, **NO_PLACE,
         "latest_time": T1.isoformat(), "latest_value": "running"},
    ]
    assert all(stream.keys() == STREAM_KEYS for stream in streams)

# Asserts that one query asks for every stream's attributes and only its newest reading, and two more ask where
# the streams sit: their hosts, and the units upstream of them
@pytest.mark.fast
def test_live_streams_query_shape():
    acq = FakeAcquirium(METADATA, LATEST)
    live_streams(acq)
    assert [query.calls for query in acq.queries] == [
        [("measurement", {"alias": "point"}),
         ("include", ("quantity_kind", "unit", "data_source", "substance", "is_disconnected")),
         ("dataframe", {"shape": "narrow", "limit": 1, "order": "desc", "cast_value": "float"})],
        [("measurement", {"alias": "point"}),
         ("context", {"alias": "host"}),
         ("include", ("label", "type", "process"))],
        [("measurement", {"alias": "point"}),
         ("context", {"via": "upstream", "alias": "upstream"}),
         ("include", ("process",))],
    ]

# Asserts that with no streams registered nothing more is asked or fetched and the list is empty
@pytest.mark.fast
def test_live_streams_empty():
    acq = FakeAcquirium(pl.DataFrame({"point": []}))
    assert live_streams(acq) == []
    assert len(acq.queries) == 1
    assert all(name != "dataframe" for name, _ in acq.queries[0].calls)

# Asserts that a stream is filed under one host: the equipment rather than its connection point, with the WaTr
# class rather than the S223 class the same equipment also has
@pytest.mark.fast
def test_live_streams_picks_one_host_per_stream():
    streams = by_point(live_streams(FakeAcquirium(PLANT, hosts=HOSTS, upstream=UPSTREAM)))
    pressure = streams["ns1:feed_pressure"]
    assert (pressure["host"], pressure["host_label"], pressure["host_type"]) == ("ns1:feed-pump", "UF feed pump", "watr:Pump")
    # two classes of the same rank: the first by name, so the answer is the same on every poll
    toc = streams["ns1:toc"]
    assert (toc["host"], toc["host_label"], toc["host_type"]) == ("ns1:pipe-7", None, "s223:Connection")

# Asserts that a stream gets every process of its host, and the processes of the unit upstream only when its host
# has none (a sensor on a pipe watches the water leaving the unit that feeds the pipe)
@pytest.mark.fast
def test_live_streams_processes_come_from_the_host_or_the_unit_upstream():
    streams = by_point(live_streams(FakeAcquirium(PLANT, hosts=HOSTS, upstream=UPSTREAM)))
    assert streams["ns1:uv_current"]["processes"] == ["watr:Process-AdvancedOxidation", "watr:Process-UVIrradiation"]
    assert streams["ns1:toc"]["processes"] == ["watr:Process-Ozonation"]
    assert streams["ns1:feed_pressure"]["processes"] == []

# Asserts that a raw channel is flagged as not described and sits nowhere, and that a substance is passed on
@pytest.mark.fast
def test_live_streams_flags_raw_channels():
    streams = by_point(live_streams(FakeAcquirium(PLANT, hosts=HOSTS, upstream=UPSTREAM)))
    raw = streams["acq:raw"]
    assert raw["described"] is False
    assert {key: raw[key] for key in NO_PLACE} == NO_PLACE
    assert streams["ns1:toc"]["described"] is True
    assert streams["ns1:toc"]["substance"] == "watr:Constituent-OrganicCarbon"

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
