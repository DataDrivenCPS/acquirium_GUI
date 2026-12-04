import { useEffect, useRef } from 'react'
import { ReactFlow, type ReactFlowInstance } from '@xyflow/react'
import type { GraphEdge, GraphNode } from '../../api/types'
import { toFlow } from './layout'

// How far out the graph can zoom, here and when it is fitted to its box.
// Fixes: React Flow's default (0.5) stopped a wide query (11 tanks) from fitting, so it was clipped at both sides.
const MIN_ZOOM = 0.1

// One graph, zoomed to fit its box. React Flow fits only when it is created (the fitView prop), so the canvas fits
// again whenever its box gets a new size, but not to a box of no size (a folded window).
// Fixes: a graph drawn while its window was folded was fitted to no size, and opened mostly off-screen.
function GraphCanvas({ nodes, edges }: { nodes: GraphNode[]; edges: GraphEdge[] }) {
  const flow = toFlow(nodes, edges)
  const box = useRef<HTMLDivElement>(null) // the canvas element, whose size is watched
  const instance = useRef<ReactFlowInstance | null>(null) // React Flow's controls, handed over once it is ready

  useEffect(() => {
    // ResizeObserver calls back whenever the watched element's size changes
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0 && entry.contentRect.height > 0) void instance.current?.fitView()
    })
    observer.observe(box.current!)
    return () => observer.disconnect() // stop watching when the canvas is removed
  }, [])

  return (
    <div ref={box} className="graph-canvas">
      <ReactFlow
        nodes={flow.nodes}
        edges={flow.edges}
        fitView
        minZoom={MIN_ZOOM}
        nodesConnectable={false}
        onInit={(ready) => {
          instance.current = ready
        }}
      />
    </div>
  )
}

export default GraphCanvas
