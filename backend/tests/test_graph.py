import pytest
from acquirium_gui.graph import build_matched_graph
import acquirium_gui.graph as graph_module
from types import SimpleNamespace

# This file holds tests for the functionality of the graph visualization window

# One row per matched node: [uri, class, label], as the nodes query returns them
P1_ROW = ['urn:swro/P1', 'https://watermetadata.org/ontology/watr#Pump', 'High-pressure Pump P1']
M1_ROW = ['urn:swro/M1', 'http://data.ashrae.org/standard223#Junction', 'Feed Mixer M1']
RO_ROW = ['urn:swro/RO', 'https://watermetadata.org/ontology/watr#ReverseOsmosisMembrane', 'Reverse Osmosis Stage']

# One row per connection: [a, b], as the edges query returns them
P1_TO_M1 = ['urn:swro/P1', 'urn:swro/M1']

# tests that class names are properly shortened
@pytest.mark.fast
def test_class_names_shortened():
    result = build_matched_graph([P1_ROW], [])
    assert result["nodes"][0]["class"] == "Pump"

# tests that a node with no label gets its id as its label
@pytest.mark.fast
def test_none_label_is_id():
    result = build_matched_graph([['urn:swro/X', 'http://example.org#Thing', None]], [])
    assert result["nodes"][0]["label"] == 'urn:swro/X'

@pytest.mark.fast
def test_matched_nodes_with_no_edges_still_appear():
    result = build_matched_graph([P1_ROW, RO_ROW], [])
    assert len(result["nodes"]) == 2
    assert result["edges"] == []

@pytest.mark.fast
def test_edge_between_two_matched_nodes_is_kept():
    result = build_matched_graph([P1_ROW, M1_ROW], [P1_TO_M1])
    assert len(result["nodes"]) == 2
    assert result["edges"] == [{"source": 'urn:swro/P1', "target": 'urn:swro/M1'}]

@pytest.mark.fast
def test_edge_with_one_unmatched_end_is_dropped():
    result = build_matched_graph([P1_ROW], [P1_TO_M1])
    assert len(result["nodes"]) == 1
    assert result["edges"] == []

# Stands in for the query object: knows which URIs it matched, and which of those are measurement (data) nodes
class FakeQuery:
    def __init__(self, matched, data_nodes=()):
        self.matched = matched
        self.data_nodes = data_nodes

    def resolved_nodes(self, only_data_nodes=False):
        return list(self.data_nodes if only_data_nodes else self.matched)

# Stands in for acq: answers the edges query with edge_rows and the nodes query with node_rows,
# and records every query text it was sent in `sent`
def fake_graph_acq(node_rows, edge_rows, sent):
    def sparql_query(query, **kwargs):
        sent.append(query)
        return {"rows": edge_rows if "connectedTo" in query else node_rows}
    return SimpleNamespace(client=SimpleNamespace(sparql_query=sparql_query))

@pytest.mark.fast
def test_matched_graph_returns_matched_nodes_and_their_connections(monkeypatch):
    monkeypatch.setattr(graph_module, "build_query", lambda acq, spec: FakeQuery(['urn:swro/P1', 'urn:swro/M1']))
    acq = fake_graph_acq([P1_ROW, M1_ROW], [P1_TO_M1], [])
    result = graph_module.matched_graph(acq, None)
    assert len(result["nodes"]) == 2
    assert result["edges"] == [{"source": 'urn:swro/P1', "target": 'urn:swro/M1'}]

@pytest.mark.fast
def test_nothing_matched_is_empty_graph(monkeypatch):
    monkeypatch.setattr(graph_module, "build_query", lambda acq, spec: FakeQuery([]))
    sent = []
    result = graph_module.matched_graph(fake_graph_acq([], [], sent), None)
    assert result == {"nodes": [], "edges": []}
    assert sent == []

@pytest.mark.fast
def test_measurememt_nodes_leftout(monkeypatch):
    monkeypatch.setattr(graph_module, "build_query", lambda acq, spec: FakeQuery(['urn:swro/P1', 'urn:swro/P1-out-pressure'], data_nodes=['urn:swro/P1-out-pressure']))
    sent = []
    graph_module.matched_graph(fake_graph_acq([P1_ROW], [], sent), None)
    assert 'urn:swro/P1' in sent[0]
    assert 'P1-out-pressure' not in sent[0]



