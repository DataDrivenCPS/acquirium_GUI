import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockFetch } from '../../support/mockFetch'
import GraphWindow from '../../../src/components/graph/GraphWindow'

const GRAPH = {
  source: 'live',
  nodes: [
    { id: 'urn:swro/P1', label: 'High-pressure Pump P1', class: 'Pump' },
    { id: 'urn:swro/M1', label: 'Feed Mixer M1', class: 'Junction' },
  ],
  edges: [{ source: 'urn:swro/P1', target: 'urn:swro/M1' }],
}

// jsdom has no ResizeObserver, which React Flow uses to measure its canvas, so give it one that does nothing
class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('GraphWindow', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  })

  it('draws each piece of equipment by its label', async () => {
    mockFetch({ 'GET /api/graph': { body: GRAPH } })
    render(<GraphWindow />)
    const graph = screen.getByRole('region', { name: 'Graph' })
    expect(await within(graph).findByText('High-pressure Pump P1')).toBeInTheDocument()
    expect(within(graph).getByText('Feed Mixer M1')).toBeInTheDocument()
  })

  it('flags sample graph data', async () => {
    mockFetch({ 'GET /api/graph': { body: { ...GRAPH, source: 'sample' } } })
    render(<GraphWindow />)
    const graph = screen.getByRole('region', { name: 'Graph' })
    expect(await within(graph).findByText('Sample data')).toBeInTheDocument()
  })

  it('says it is waiting while the backend has not answered yet', async () => {
    mockFetch({}) // every request fails, like a backend that is still starting
    render(<GraphWindow />)
    expect(await screen.findByText('Waiting for the backend to start…')).toBeInTheDocument()
  })

})