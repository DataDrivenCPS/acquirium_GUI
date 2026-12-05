import { act, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GraphCanvas from '../../../src/components/graph/GraphCanvas'

// React Flow is replaced by a stand-in that hands over its fitView and keeps the minZoom it was given: these tests are
// about how the canvas fits the graph, not about drawing (GraphWindow.test.tsx draws with the real one)
const { fitView, given } = vi.hoisted(() => ({ fitView: vi.fn(), given: { minZoom: undefined as number | undefined } }))
vi.mock('@xyflow/react', async (importOriginal) => {
  const { useEffect } = await import('react')
  return {
    ...(await importOriginal<typeof import('@xyflow/react')>()),
    ReactFlow: ({ onInit, minZoom }: { onInit: (flow: { fitView: typeof fitView }) => void; minZoom?: number }) => {
      given.minZoom = minZoom
      useEffect(() => {
        onInit({ fitView })
      }, [onInit])
      return null
    },
  }
})

// jsdom has no ResizeObserver; this one lets a test say what size the canvas became
let resize: (width: number, height: number) => void = () => {}
class FakeResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    resize = (width, height) => callback([{ contentRect: { width, height } } as ResizeObserverEntry], this as unknown as ResizeObserver)
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

const NODES = [{ id: 'urn:swro/P1', label: 'High-pressure Pump P1', class: 'Pump' }]

describe('GraphCanvas', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    fitView.mockClear()
  })

  it('fits the graph again when the canvas gets a new size, such as when its folded window is opened', () => {
    render(<GraphCanvas nodes={NODES} edges={[]} />)
    act(() => resize(600, 360))
    expect(fitView).toHaveBeenCalledTimes(1)
  })

  it('does not fit the graph to a canvas of no size, such as one in a folded window', () => {
    render(<GraphCanvas nodes={NODES} edges={[]} />)
    act(() => resize(0, 0))
    expect(fitView).not.toHaveBeenCalled()
  })

  it("can zoom out far enough to fit a wide graph, further than React Flow's default of 0.5", () => {
    render(<GraphCanvas nodes={NODES} edges={[]} />)
    expect(given.minZoom).toBeLessThan(0.5)
  })
})
