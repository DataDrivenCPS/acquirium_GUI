import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useWidth } from '../../src/hooks/useWidth'

// A box that says how wide it has been measured to be
function Box() {
  const [ref, width] = useWidth<HTMLDivElement>(640)
  return <div ref={ref}>{width} wide</div>
}

// Stands in for the browser's ResizeObserver, which the simulated page of the tests does not have: it keeps what was
// observed, and `resize` reports a new width the way the browser would
function stubResizeObserver() {
  const observed: Element[] = []
  let report: (entries: { contentRect: { width: number } }[]) => void = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: typeof report) {
      report = callback
    }
    observe(element: Element) {
      observed.push(element)
    }
    disconnect = disconnect
  })
  return { observed, disconnect, resize: (width: number) => act(() => report([{ contentRect: { width } }])) }
}

describe('useWidth', () => {
  it('is the given width where nothing can be measured', () => {
    render(<Box />)
    expect(screen.getByText('640 wide')).toBeInTheDocument()
  })

  it('follows the width of the element it is attached to', () => {
    const { observed, resize } = stubResizeObserver()
    render(<Box />)
    expect(observed).toEqual([screen.getByText('640 wide')])
    resize(912.6)
    expect(screen.getByText('912 wide')).toBeInTheDocument() // whole pixels
  })

  it('keeps its width while the element is hidden, which measures as zero', () => {
    const { resize } = stubResizeObserver()
    render(<Box />)
    resize(500)
    resize(0)
    expect(screen.getByText('500 wide')).toBeInTheDocument()
  })

  it('stops measuring when the element leaves the page', () => {
    const { disconnect } = stubResizeObserver()
    render(<Box />).unmount()
    expect(disconnect).toHaveBeenCalledTimes(1)
  })
})
