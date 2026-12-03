import dagre from '@dagrejs/dagre'
import { MarkerType, Position, type Node, type Edge } from '@xyflow/react'
import type { GraphNode, GraphEdge } from '../../api/types'

// Required for dagre to know how big each node box is
const NODE_WIDTH = 180
const NODE_HEIGHT = 60
const EDGE_COLOR = '#b5b5b5'

// Turns the backend's nodes and edges into what React Flow draws, with dagre placing the nodes left to right
export function toFlow(nodes: GraphNode[], edges: GraphEdge[]): { nodes: Node[]; edges: Edge[] } {
  // Describe the graph to dagre, flowing left to right
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 80 })
  g.setDefaultEdgeLabel(() => ({}))
  nodes.forEach((node) => g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT }))
  edges.forEach((edge) => g.setEdge(edge.source, edge.target))

  // Let dagre work out each node's position
  dagre.layout(g)

  // Build React Flow's nodes and edges from dagre's answer
  return {
    nodes: nodes.map((node) => {
      const spot = g.node(node.id) // dagre's answer for this node: { x, y, ... }
      return {
        id: node.id,
        position: { x: spot.x - NODE_WIDTH / 2, y: spot.y - NODE_HEIGHT / 2 },
        data: { label: node.label },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        style: { width: NODE_WIDTH, height: NODE_HEIGHT },
      }
    }),
    edges: edges.map((edge) => ({
      id: `${edge.source}->${edge.target}`,
      source: edge.source,
      target: edge.target,
      style: { strokeWidth: 4, stroke: EDGE_COLOR },
      markerEnd: { type: MarkerType.ArrowClosed, width: 35, height: 40, markerUnits: 'userSpaceOnUse', color: EDGE_COLOR },
    })),
  }
}