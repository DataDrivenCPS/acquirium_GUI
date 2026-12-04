import Window from '../layout/Window'
import type { GraphResponse, QueryStep } from '../../api/types'
import { ReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import './GraphWindow.css'
import { toFlow } from './layout'
import { toRequest } from '../query/steps'
import { useDebouncedPost  } from '../../hooks/useDebouncedPost'

// The graph of the steps' matches: a hint until the first Run, then the graph for the steps that last ran
function GraphWindow({ steps }: { steps: QueryStep[] | null }) {
  return (
    <Window title="Graph" area="graph">
      {steps === null ? <p className="muted">Run a query to see its graph.</p> : <GraphBody steps={steps} />}
    </Window>
  )
}

// Asks the backend for the graph of these steps and draws it
function GraphBody({ steps }: { steps: QueryStep[] }) {
  const result = useDebouncedPost<GraphResponse>('/api/graph', { steps: toRequest(steps) })
  if (result.state === 'loading') return <p className="muted">Loading…</p>
  if (result.state === 'error') return <p role="alert" className="text-error">{result.message}</p>
  if (result.data.nodes.length === 0) return <p className="muted">The query matched no equipment.</p>
  const flow = toFlow(result.data.nodes, result.data.edges)
  // fitView only applies when the canvas is created, so a changed graph gets a new canvas (React replaces
  // an element whose key changes), which resets the zoom and position
  const graphKey = JSON.stringify([result.data.nodes, result.data.edges])
  return (
    <div className="graph-canvas">
      <ReactFlow key={graphKey} nodes={flow.nodes} edges={flow.edges} fitView nodesConnectable={false} />
    </div>
  )
}

export default GraphWindow 
