GRAPH_QUERY = """
    PREFIX s223: <http://data.ashrae.org/standard223#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>

    SELECT ?a ?aClass ?aLabel ?b ?bClass ?bLabel WHERE {
        ?a s223:connectedTo ?b .
        OPTIONAL { ?a a ?aClass }
        OPTIONAL { ?a rdfs:label ?aLabel }
        OPTIONAL { ?b a ?bClass }
        OPTIONAL { ?b rdfs:label ?bLabel }
    }
"""

# Builds nodes in graph per piece of equipment and one edge per connection
def build_graph(rows):
    edges = []
    nodes = {}
    for a, a_class, a_label, b, b_class, b_label in rows:
        edges.append({"source": a, "target": b}) 
        nodes[a] = {"id": a, "label": a_label or a, "class": shorten_class_name_helper(a_class)}
        nodes[b] = {"id": b, "label": b_label or b, "class": shorten_class_name_helper(b_class)}
    return {"nodes": list(nodes.values()), "edges": edges} 

# Gets rid of fluff at beginning of class name for graph display
def shorten_class_name_helper(uri):
    if uri is None:
        return None
    return uri.replace('#', '/').rsplit('/', 1)[-1]

# Asks Acquirium for the plant's connections and returns them as nodes and edges
def live_graph(acq):
    result= acq.client.sparql_query(GRAPH_QUERY, wait_for_fresh=True)
    return build_graph(result['rows'])