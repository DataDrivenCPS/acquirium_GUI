import { act, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QueryStep } from '../../../src/api/types'
import GraphWindow from '../../../src/components/graph/GraphWindow'
import { mockFetch, requestBodies } from '../../support/mockFetch'

const GRAPH = {
  source: 'live',
  nodes: [
    { id: 'urn:swro/P1', label: 'High-pressure Pump P1', class: 'Pump' },
    { id: 'urn:swro/M1', label: 'Feed Mixer M1', class: 'Junction' },
  ],
  edges: [{ source: 'urn:swro/P1', target: 'urn:swro/M1' }],
}

// The steps of a run: one Entity step asking for pumps
const STEPS: QueryStep[] = [{ kind: 'entity', cls: 'Pump', cls_uri: '', uri: '', alias: '', filters: [] }]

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

  it('asks for a Run and sends nothing before the first one', () => {
    const fetchMock = mockFetch({})
    render(<GraphWindow steps={null} />)
    expect(screen.getByText('Run a query to see its graph.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('draws each matched piece of equipment by its label', async () => {
    mockFetch({ 'POST /api/graph': { body: GRAPH } })
    render(<GraphWindow steps={STEPS} />)
    const graph = screen.getByRole('region', { name: 'Graph' })
    expect(await within(graph).findByText('High-pressure Pump P1')).toBeInTheDocument()
    expect(within(graph).getByText('Feed Mixer M1')).toBeInTheDocument()
  })

    it('sends the steps it was given', async () => {
    const fetchMock = mockFetch({ 'POST /api/graph': { body: GRAPH } })
    render(<GraphWindow steps={STEPS} />)
    await screen.findByText('High-pressure Pump P1') // waits until the answer has arrived, so the request has been sent
    expect(requestBodies(fetchMock, 'POST /api/graph')).toEqual([
      { steps: [expect.objectContaining({ kind: 'entity', cls: 'Pump' })] },
    ])
  })

  it('says so when the query matched no equipment', async () => {
    mockFetch({ 'POST /api/graph': { body: { ...GRAPH, nodes: [], edges: [] } } })
    render(<GraphWindow steps={STEPS} />)
    expect(await screen.findByText('The query matched no equipment.')).toBeInTheDocument()
  })

  it('shows why the backend rejected the query', async () => {
    mockFetch({ 'POST /api/graph': { status: 400, body: { detail: 'No match for "pumpp"' } } })
    render(<GraphWindow steps={STEPS} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('No match for "pumpp')
  })

  // React Flow fits the graph to the window only when its canvas is first created, so a new canvas
  // is how the zoom and position get reset
  it.each([
    { change: 'a different graph arrives', next: { ...GRAPH, nodes: [GRAPH.nodes[0]], edges: [] }, reset: true },
    { change: 'the same graph arrives again', next: GRAPH, reset: false },
  ])('resets zoom and position only when the graph changes: $change', async ({ next, reset }) => {
    let reply = GRAPH
    const fetchMock = mockFetch({ 'POST /api/graph': () => ({ body: reply }) })
    const { container, rerender } = render(<GraphWindow steps={STEPS} />)
    await screen.findByText('High-pressure Pump P1')
    const before = container.querySelector('.react-flow')

    reply = next
    rerender(<GraphWindow steps={[{ ...STEPS[0], alias: 'again' } as QueryStep]} />)
    await waitFor(() => expect(requestBodies(fetchMock, 'POST /api/graph')).toHaveLength(2))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20))) // lets the second answer be drawn

    expect(container.querySelector('.react-flow') !== before).toBe(reset)
  })
})
