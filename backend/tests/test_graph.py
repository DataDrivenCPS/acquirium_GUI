import pytest
from src.graph import build_graph 
from src.graph import live_graph
from types import SimpleNamespace

# This file holds tests for the functionality of the graph visualization window

# Note this is hardcoded for the current WaterTAP sample data as of 11/29/26

# Helper
def fake_acq(rows):
    return SimpleNamespace(client=SimpleNamespace(sparql_query=lambda query, **kwargs: {"columns": [], "rows": rows}))

ROWS = [
    ['urn:swro/P1', 'https://watermetadata.org/ontology/watr#Pump', 'High-pressure Pump P1', 'urn:swro/M1', 'http://data.ashrae.org/standard223#Junction', 'Feed Mixer M1'],
    ['urn:swro/M1', 'http://data.ashrae.org/standard223#Junction', 'Feed Mixer M1', 'urn:swro/RO', 'https://watermetadata.org/ontology/watr#ReverseOsmosisMembrane', 'Reverse Osmosis Stage'],
]

NONE_ROWS = [
    ['urn:swro/P1', 'https://watermetadata.org/ontology/watr#Pump', None, 'urn:swro/M1', 'http://data.ashrae.org/standard223#Junction', None],
    ['urn:swro/M1', 'http://data.ashrae.org/standard223#Junction', None, 'urn:swro/RO', 'https://watermetadata.org/ontology/watr#ReverseOsmosisMembrane', None],
]


@pytest.mark.fast
def test_each_node_appears_once():
    result = build_graph(ROWS)
    assert len(result["nodes"]) == 3

@pytest.mark.fast
def test_edges_follow_the_rows():
    result = build_graph(ROWS)
    assert result["edges"] == [
        {"source": "urn:swro/P1", "target": "urn:swro/M1"},
        {"source": "urn:swro/M1", "target": "urn:swro/RO"},
    ]

# tests that class names are properly shortened
@pytest.mark.fast
def test_class_names_shortened():
    result = build_graph(ROWS)
    pump = next(n for n in result["nodes"] if n["id"] == "urn:swro/P1")
    assert pump["class"] == "Pump"

# tests that a row with a None label gets its id as its label
@pytest.mark.fast
def test_none_label_is_id():
    rows = [['urn:swro/X', 'http://example.org#Thing', None, 'urn:swro/Y', None, None]]
    result = build_graph(rows)
    node = next(n for n in result["nodes"] if n["id"] == "urn:swro/X")
    assert node["label"] == 'urn:swro/X'

# tests that
@pytest.mark.fast
def test_live_graph_reads_acquirium():
    result = live_graph(fake_acq(ROWS))
    assert len(result["nodes"]) == 3
    assert len(result["edges"]) == 2