import polars as pl
import pytest
from acquirium_gui.flow import CONNECTABLE, Flow, read_flow

# A small plant: inlet -> filter -> ozone -> tee, which feeds two parallel columns that join again before the
# outlet. A dosing tank feeds the ozone unit from the side, and a recycle line leads from the joint back to the
# filter.
EDGES = [
    ("inlet", "filter"), ("filter", "ozone"), ("ozone", "tee"), ("tee", "column-1"), ("tee", "column-2"),
    ("column-1", "joint"), ("column-2", "joint"), ("joint", "outlet"),
    ("dosing-tank", "ozone"),
    ("joint", "filter"),
]
PROCESSES = {"filter": ["p:Filtration"], "ozone": ["p:Ozonation"], "column-1": ["p:Adsorption"], "column-2": ["p:Biofiltration"]}

# Asserts that a unit's depth is its distance from the inlet that reaches the most units, so a side inlet (the
# dosing tank) does not pull the ozone unit to the front, and a recycle line does not move anything back
@pytest.mark.fast
def test_depth_counts_units_from_the_main_inlet():
    flow = Flow(EDGES, PROCESSES)
    assert flow.depth == {"inlet": 0, "filter": 1, "ozone": 2, "tee": 3, "column-1": 4, "column-2": 4, "joint": 5,
                          "outlet": 6, "dosing-tank": 0}

# Asserts that what the main inlet does not reach is placed from the next inlet
@pytest.mark.fast
def test_depth_of_a_separate_line_comes_from_its_own_inlet():
    flow = Flow(EDGES + [("air-tank", "blower"), ("blower", "vent")], PROCESSES)
    assert (flow.depth["air-tank"], flow.depth["blower"], flow.depth["vent"]) == (0, 1, 2)
    assert flow.depth["outlet"] == 6

# Asserts that a plant with no topology has no depths and no stages
@pytest.mark.fast
def test_empty_flow():
    flow = Flow([], {})
    assert flow.depth == {}
    assert flow.stage(["anything"]) == []

# Asserts that a place comes after its own unit's process, else after the nearest process upstream, however many
# units away; after both when two are equally near; and after none when nothing upstream has a process
@pytest.mark.fast
@pytest.mark.parametrize("units, expected", [
    (["ozone"], ["p:Ozonation"]),
    (["tee"], ["p:Ozonation"]),
    (["outlet"], ["p:Adsorption", "p:Biofiltration"]),
    (["inlet"], []),
    (["dosing-tank"], []),
    (["column-1", "inlet"], ["p:Adsorption"]),
    ([], []),
])
def test_stage_is_the_nearest_process_at_or_upstream(units, expected):
    assert Flow(EDGES, PROCESSES).stage(units) == expected

class FakeFlowQuery:
    """Stands in for one acq.query(): metadata() answers with the table of the node the query ends on."""

    def __init__(self, tables):
        self.tables = tables
        self.node = None
        self.calls = []

    def entity(self, cls, **kwargs):
        self.calls.append(("entity", cls, kwargs))
        self.node = kwargs["alias"]
        return self

    def related(self, cls, **kwargs):
        self.calls.append(("related", cls, kwargs))
        self.node = kwargs["alias"]
        return self

    def include(self, *names):
        self.calls.append(("include", names))
        return self

    def metadata(self):
        return self.tables[self.node]

class FakeAcquirium:
    def __init__(self, fed, node):
        self.tables = {"fed": fed, "node": node}
        self.queries = []

    def query(self):
        self.queries.append(FakeFlowQuery(self.tables))
        return self.queries[-1]

# Asserts that the flow is read with two graph queries (each unit with the units it feeds directly, and each
# unit's processes) and built from their rows; a unit with two processes has two rows
@pytest.mark.fast
def test_read_flow_asks_for_the_links_and_the_processes():
    fed = pl.DataFrame({"feeder": ["ns1:inlet", "ns1:filter"], "fed": ["ns1:filter", "ns1:uv"]})
    node = pl.DataFrame({"node": ["ns1:inlet", "ns1:filter", "ns1:uv", "ns1:uv"],
                         "node.process": [None, "watr:Process-Filtration", "watr:Process-UVIrradiation", "watr:Process-AdvancedOxidation"]})
    acq = FakeAcquirium(fed, node)
    flow = read_flow(acq)
    assert [query.calls for query in acq.queries] == [
        [("entity", CONNECTABLE, {"alias": "feeder"}),
         ("related", CONNECTABLE, {"frm": "feeder", "direction": "downstream", "max_depth": 1, "alias": "fed"})],
        [("entity", CONNECTABLE, {"alias": "node"}), ("include", ("process",))],
    ]
    assert flow.depth == {"ns1:inlet": 0, "ns1:filter": 1, "ns1:uv": 2}
    assert flow.stage(["ns1:uv"]) == ["watr:Process-AdvancedOxidation", "watr:Process-UVIrradiation"]

# Asserts that a plant model with no topology gives an empty flow (Acquirium answers with empty tables)
@pytest.mark.fast
def test_read_flow_with_no_topology():
    flow = read_flow(FakeAcquirium(pl.DataFrame({"feeder": []}), pl.DataFrame({"node": []})))
    assert flow.depth == {}
