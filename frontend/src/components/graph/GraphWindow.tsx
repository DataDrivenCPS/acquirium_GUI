import Window from '../layout/Window'
import type { GraphResponse } from '../../api/types'
import { usePolledJson } from '../../hooks/usePolledJson'
import PolledBody from '../layout/PolledBody'
import { ReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import './GraphWindow.css'
import { toFlow } from './layout'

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
