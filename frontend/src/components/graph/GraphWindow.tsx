import Window from '../layout/Window'
import type { GraphNode, GraphEdge, GraphResponse } from '../../api/types'
import { usePolledJson } from '../../hooks/usePolledJson'
import PolledBody from '../layout/PolledBody'
import { ReactFlow, MarkerType, Position, type Node, type Edge } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import './GraphWindow.css'
import dagre from '@dagrejs/dagre'

// Required for dagre to know how big each node box is
const NODE_WIDTH = 180
const NODE_HEIGHT = 60
const EDGE_COLOR = '#b5b5b5'

// Turns the backend's nodes and edges into what React Flow draws; nodes sit in a row for now
function toFlow(nodes: GraphNode[], edges: GraphEdge[]): { nodes: Node[]; edges: Edge[] } {
  // Describe the graph to dagre, flowing left to right
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 80 })
  g.setDefaultEdgeLabel(() => ({}))
  nodes.forEach((node) => g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT }))
  edges.forEach((edge) => g.setEdge(edge.source, edge.target))

  // Let dagre work out each node's position
  dagre.layout(g)

  // Build React Flow's nodes from dagre's answer
  return {
    nodes: nodes.map((node) => {
      const spot = g.node(node.id) // dagre's answer for this node: { x, y, ... }
      return {
        id: node.id,
        position: { x: spot.x - NODE_WIDTH / 2, y: spot.y - NODE_HEIGHT / 2 },
        data: { label: node.label },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        style: { width: NODE_WIDTH, height: NODE_HEIGHT }
      }
    }),
    edges: edges.map((edge) => ({ 
      id: `${edge.source}->${edge.target}`, 
      source: edge.source, 
      target: edge.target ,
      style: {strokeWidth: 4, stroke: EDGE_COLOR},
      markerEnd: { type: MarkerType.ArrowClosed, width: 35, height: 40, markerUnits: 'userSpaceOnUse', color: EDGE_COLOR }
      
    })),
  }
}

// Displays the plant's equipment and connections as a graph
function GraphWindow() {
  const result = usePolledJson<GraphResponse>('/api/graph')

  return (
    <Window title="Graph" area="graph" source={result.state === 'ok' ? result.data.source : undefined}>
      <PolledBody result={result}>
        {({ nodes, edges }) => {
          const flow = toFlow(nodes, edges)
          return (
            <div className="graph-canvas">
              <ReactFlow nodes={flow.nodes} edges={flow.edges} fitView />
            </div>
  )
}}
      </PolledBody>
</Window>
  )
}

export default GraphWindow 
