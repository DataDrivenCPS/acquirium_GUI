import { describe, expect, it } from 'vitest'
import type { GraphEdge, GraphNode } from '../../../src/api/types'
import { toFlow } from '../../../src/components/graph/layout'

const NODES: GraphNode[] = [
  { id: 'urn:swro/P1', label: 'High-pressure Pump P1', class: 'Pump' },
  { id: 'urn:swro/M1', label: 'Feed Mixer M1', class: 'Junction' },
  { id: 'urn:swro/RO', label: 'Reverse Osmosis Stage', class: 'ReverseOsmosisMembrane' },
]
const EDGES: GraphEdge[] = [
  { source: 'urn:swro/P1', target: 'urn:swro/M1' },
  { source: 'urn:swro/M1', target: 'urn:swro/RO' },
]

describe('toFlow', () => {
  it('makes one flow node per node, keeping its label', () => {
    const flow = toFlow(NODES, EDGES)
    expect(flow.nodes).toHaveLength(3)
    expect(flow.nodes.find((n) => n.id === 'urn:swro/P1')!.data.label).toBe('High-pressure Pump P1')
  })

  it('places nodes left to right, following the connections', () => {
    const flow = toFlow(NODES, EDGES)
    // a small helper: the x position of the node with this id
    const x = (id: string) => flow.nodes.find((n) => n.id === id)!.position.x
    expect(x('urn:swro/P1')).toBeLessThan(x('urn:swro/M1'))
    expect(x('urn:swro/M1')).toBeLessThan(x('urn:swro/RO'))
  })

  it('names each edge source->target', () => {
    const flow = toFlow(NODES, EDGES)
    // flow.edges holds the edge objects; .map((e) => e.id) turns them into a list of just their ids
    expect(flow.edges.map((e) => e.id)).toEqual([
            'urn:swro/P1->urn:swro/M1',
            'urn:swro/M1->urn:swro/RO',
    ])
  })
})