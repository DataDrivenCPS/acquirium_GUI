import Window from '../layout/Window'
import type { GraphResponse, QueryStep } from '../../api/types'
import '@xyflow/react/dist/style.css'
import './GraphWindow.css'
import GraphCanvas from './GraphCanvas'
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
  // A changed graph gets a new canvas (React replaces an element whose key changes), so it is fitted afresh.
  // Fixes: a new graph kept the old one's zoom and position.
  const graphKey = JSON.stringify([result.data.nodes, result.data.edges])
  return <GraphCanvas key={graphKey} nodes={result.data.nodes} edges={result.data.edges} />
}

export default GraphWindow 
