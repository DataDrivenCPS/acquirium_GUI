import re
from acquirium_gui.query_builder import build_query


EDGES_QUERY = """
    PREFIX s223: <http://data.ashrae.org/standard223#>
    SELECT ?a ?b WHERE { ?a s223:connectedTo ?b }
"""


# A URI is safe to put between < > in a query if it has no spaces or characters that could end the URI early
def _is_safe_iri(uri):
    return re.fullmatch(r'[^\s<>"{}|\\^`]+', uri) is not None

# The labels-and-classes query for exactly these nodes
def _nodes_query(uris):
    values = " ".join(f"<{u}>" for u in uris)
    return f"""
        PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
        SELECT ?n ?nClass ?nLabel WHERE {{
            VALUES ?n {{ {values} }}
            OPTIONAL {{ ?n a ?nClass }}
            OPTIONAL {{ ?n rdfs:label ?nLabel }}
        }}
    """

# Builds the graph of the matched nodes: every matched node, and the connections between two matched nodes
def build_matched_graph(node_rows, edge_rows):
    nodes = {}
    edges = []
    for uri, n_class, label in node_rows: # node_rows: [uri, class, label] for each matched node
        nodes[uri] = {"id": uri, "label": label or uri, "class": shorten_class_name_helper(n_class)}
    for a, b in edge_rows: # edge_rows: [a, b] for each connectedTo pair
        if a in nodes and b in nodes:
            edges.append({"source": a, "target": b}) 
    return {"nodes": list(nodes.values()), "edges": edges} 
    
# The graph of what the steps match: every matched piece of equipment and the connections between them
def matched_graph(acq, spec):
    query = build_query(acq, spec)

    # Every matched node's full URI, minus the measurement (data) nodes, which are readings, not equipment
    matched = set(query.resolved_nodes()) - set(query.resolved_nodes(only_data_nodes=True))
    uris = sorted(u for u in matched if _is_safe_iri(u))

    # Nothing matched: return an empty graph (a VALUES list with nothing in it would not be valid SPARQL)
    if not uris:
        return {"nodes": [], "edges": []}

    # Ask Acquirium for the nodes' labels and classes and for every connection, then keep what matches
    node_rows = acq.client.sparql_query(_nodes_query(uris), wait_for_fresh=True)['rows']
    edge_rows = acq.client.sparql_query(EDGES_QUERY, wait_for_fresh=True)['rows']
    return build_matched_graph(node_rows, edge_rows)

# A class's local name for display: 'http://...watr#Pump' -> 'Pump'
def shorten_class_name_helper(uri):
    if uri is None:
        return None
    return uri.replace('#', '/').rsplit('/', 1)[-1]

