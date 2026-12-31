import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { Series, SeriesStates } from '../../../src/api/types'
import SeriesChart from '../../../src/components/plot/SeriesChart'

const at = (time: string) => Date.parse(`2026-12-15T${time}:00Z`)
// An hour of 5-minute buckets, of which the stream has three: two in a row, then one after a silent stretch
const PERIOD = { start: at('15:00'), end: at('16:00'), everyMs: 300_000 }
const LINE: Series = {
  point: 'plant:toc',
  times: ['2026-12-15T15:00:00+00:00', '2026-12-15T15:05:00+00:00', '2026-12-15T15:30:00+00:00'],
  values: [1.5, 2.5, 3.5],
  states: null,
}
// A valve over the same hour, in its 12 buckets of 5 minutes: OFF, then ON from inside bucket 5 (15:25) to inside
// bucket 8 (15:40), then OFF again. Bucket 5 is 0.4 OFF and 0.6 ON, bucket 8 is 0.2 ON and 0.8 OFF.
const VALVE: SeriesStates = { names: ['OFF', 'ON'], spans: [[[0, 4, 1], [5, 5, 0.4], [8, 8, 0.8], [9, 11, 1]], [[5, 5, 0.6], [6, 7, 1], [8, 8, 0.2]]], newest: 'OFF', until: '2026-12-15T15:57:00+00:00' }
const TEXT: Series = { point: 'plant:toc', times: [], values: [], states: VALVE }

describe('SeriesChart', () => {
  const show = (props: Partial<ComponentProps<typeof SeriesChart>> = {}) => {
    const onHover = vi.fn()
    const onBand = vi.fn()
    const onZoom = vi.fn()
    const onRemove = vi.fn()
    const { container } = render(
      <SeriesChart
        title="Inlet TOC"
        detail="Feed pipe"
        unit="PPM"
        series={LINE}
        period={PERIOD}
        width={640}
        stale={false}
        hover={null}
        onHover={onHover}
        band={null}
        onBand={onBand}
        onZoom={onZoom}
        onRemove={onRemove}
        {...props}
      />,
    )
    return { onHover, onBand, onZoom, onRemove, container }
  }
  // a drag: the pointer goes down at one x, moves to another and (unless told not to) is let go there
  const drag = (from: number, to: number, letGo = true) => {
    fireEvent.pointerDown(drawing(), { clientX: from, button: 0 })
    fireEvent.pointerMove(drawing(), { clientX: to })
    if (letGo) fireEvent.pointerUp(drawing(), { clientX: to })
  }
  // whether two times are the same to the second: a position in whole pixels is not a whole number of milliseconds
  const expectStretch = (stretch: number[], start: string, end: string) => {
    expect(Math.abs(stretch[0] - at(start))).toBeLessThan(1000)
    expect(Math.abs(stretch[1] - at(end))).toBeLessThan(1000)
  }
  const chart = () => within(screen.getByRole('figure', { name: 'Inlet TOC' }))
  const drawing = () => chart().getByRole('img')

  it('names the stream and where it sits, and draws its line', () => {
    const { container } = show()
    expect(chart().getByText('Inlet TOC')).toBeInTheDocument()
    expect(chart().getByText('Feed pipe')).toBeInTheDocument()
    expect(drawing()).toHaveAccessibleName('Inlet TOC: 3 values from 1.5 to 3.5 PPM')
    expect(container.querySelector('.chart-line')).toHaveAttribute('d', expect.stringMatching(/^M/))
  })

  it('breaks the line where buckets are missing', () => {
    const { container } = show()
    // each M starts a new piece of the line: the two buckets in a row, then the one on its own
    expect(container.querySelector('.chart-line')!.getAttribute('d')!.match(/M/g)).toHaveLength(2)
  })

  it('reads out the newest value while no time is pointed at', () => {
    const { container } = show()
    expect(chart().getByRole('status')).toHaveTextContent(/^3\.5 PPM \d{4}-\d\d-\d\d \d\d:\d\d$/)
    expect(container.querySelector('.chart-crosshair')).not.toBeInTheDocument()
    expect(container.querySelector('.chart-dot')).not.toBeInTheDocument()
  })

  it('reads out the time to the second when the buckets are shorter than a minute', () => {
    show({ period: { ...PERIOD, everyMs: 10_000 } })
    expect(chart().getByRole('status')).toHaveTextContent(/^3\.5 PPM \d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
  })

  it('reads out the bucket of the time pointed at, and marks it on the line', () => {
    const { container } = show({ hover: at('15:05') })
    expect(chart().getByRole('status')).toHaveTextContent(/^2\.5 PPM/)
    expect(container.querySelector('.chart-crosshair')).toBeInTheDocument()
    expect(container.querySelector('.chart-dot')).toBeInTheDocument()
  })

  it('says so when the time pointed at has no reading, and marks only the time', () => {
    const { container } = show({ hover: at('15:15') })
    expect(chart().getByRole('status')).toHaveTextContent(/^no reading/)
    expect(container.querySelector('.chart-crosshair')).toBeInTheDocument()
    expect(container.querySelector('.chart-dot')).not.toBeInTheDocument()
  })

  it('tells which time the pointer is at, and when the pointer has left', () => {
    const { onHover } = show()
    // the plot runs from x = 52 to x = 628 in a drawing 640 wide, so x = 340 is the middle of the hour
    fireEvent.pointerMove(drawing(), { clientX: 340 })
    expect(onHover).toHaveBeenCalledTimes(1)
    expect(Math.abs(onHover.mock.calls[0][0] - at('15:30'))).toBeLessThan(1000)
    fireEvent.pointerMove(drawing(), { clientX: 10 }) // left of the plot, over the numbers of the value axis
    expect(onHover).toHaveBeenLastCalledWith(null)
    fireEvent.pointerMove(drawing(), { clientX: 340 })
    fireEvent.pointerLeave(drawing())
    expect(onHover).toHaveBeenLastCalledWith(null)
  })

  // the plot runs from x = 52 to x = 628, so x = 196 is a quarter into the hour and x = 484 three quarters
  it('tells the stretch of time being dragged over, and asks to zoom into it once the pointer is let go', () => {
    const { onBand, onZoom } = show()
    drag(196, 484, false)
    expectStretch(onBand.mock.lastCall![0], '15:15', '15:45')
    expect(onZoom).not.toHaveBeenCalled()
    fireEvent.pointerUp(drawing(), { clientX: 484 })
    expect(onZoom).toHaveBeenCalledTimes(1)
    expectStretch(onZoom.mock.calls[0], '15:15', '15:45')
    expect(onBand).toHaveBeenLastCalledWith(null) // the drag is over
  })

  it('takes a drag from right to left as the same stretch', () => {
    const { onZoom } = show()
    drag(484, 196)
    expectStretch(onZoom.mock.calls[0], '15:15', '15:45')
  })

  it('ends a drag that leaves the plot at the edge of the plot', () => {
    const { onZoom } = show()
    drag(340, 900)
    expectStretch(onZoom.mock.calls[0], '15:30', '16:00')
  })

  it('does not zoom on a click, or on a drag of a few pixels', () => {
    const { onZoom } = show()
    drag(340, 340)
    drag(340, 342)
    expect(onZoom).not.toHaveBeenCalled()
  })

  it('starts a drag only inside the plot, and only with the main button', () => {
    const { onZoom, onBand } = show()
    drag(10, 484) // from the numbers of the value axis
    fireEvent.pointerDown(drawing(), { clientX: 196, button: 2 }) // the button that opens the browser's menu
    fireEvent.pointerMove(drawing(), { clientX: 484 })
    fireEvent.pointerUp(drawing(), { clientX: 484 })
    expect(onZoom).not.toHaveBeenCalled()
    expect(onBand).not.toHaveBeenCalled()
  })

  it('drops a drag when Escape is pressed', () => {
    const { onZoom, onBand } = show()
    drag(196, 484, false)
    fireEvent.keyDown(drawing(), { key: 'Escape' })
    expect(onBand).toHaveBeenLastCalledWith(null)
    fireEvent.pointerUp(drawing(), { clientX: 484 })
    expect(onZoom).not.toHaveBeenCalled()
  })

  it('marks the stretch of time being dragged over, in whichever chart', () => {
    const { container } = show({ band: [at('15:15'), at('15:45')] })
    const band = container.querySelector('.chart-band')!
    expect(Number(band.getAttribute('x'))).toBeCloseTo(196)
    expect(Number(band.getAttribute('width'))).toBeCloseTo(288)
  })

  it('marks no stretch while none is dragged over', () => {
    const { container } = show()
    expect(container.querySelector('.chart-band')).not.toBeInTheDocument()
  })

  it('steps through the buckets with the arrow keys, starting from the newest', async () => {
    const user = userEvent.setup()
    const { onHover } = show()
    drawing().focus()
    await user.keyboard('{ArrowLeft}')
    expect(onHover).toHaveBeenLastCalledWith(at('15:30'))
  })

  it('steps to the bucket before or after the one pointed at, over a gap, and stops at the ends', async () => {
    const user = userEvent.setup()
    const { onHover } = show({ hover: at('15:05') })
    drawing().focus()
    await user.keyboard('{ArrowLeft}')
    expect(onHover).toHaveBeenLastCalledWith(at('15:00'))
    await user.keyboard('{ArrowRight}')
    expect(onHover).toHaveBeenLastCalledWith(at('15:30')) // the next bucket there is, across the gap
    await user.keyboard('{Escape}')
    expect(onHover).toHaveBeenLastCalledWith(null)
  })

  it('stays on the last bucket when stepping past it', async () => {
    const user = userEvent.setup()
    const { onHover } = show({ hover: at('15:30') })
    drawing().focus()
    await user.keyboard('{ArrowRight}')
    expect(onHover).toHaveBeenLastCalledWith(at('15:30'))
  })

  // The bars of a chart: where each begins, how wide and how high it is, and whether it is pale
  const bars = (container: HTMLElement) =>
    [...container.querySelectorAll('.chart-run')].map((bar) => {
      const [x, width, height] = ['x', 'width', 'height'].map((name) => Number(bar.getAttribute(name)))
      return { x: Math.round(x), width: Math.round(width), height, pale: bar.classList.contains('chart-run--part') }
    })

  it('draws a stream of text as a row for each state, with a bar where the stream is in that state', () => {
    const { container } = show({ series: TEXT })
    expect(drawing()).toHaveAccessibleName('Inlet TOC: states OFF, ON')
    expect([...container.querySelectorAll('.chart-lane')].map((lane) => lane.textContent)).toEqual(['OFF', 'ON'])
    // the plot runs from x = 52 to x = 628, so a bucket is 48 wide: first the three bars of OFF, then the two of ON
    expect(bars(container).map(({ x, width }) => [x, width])).toEqual([[52, 240], [292, 48], [436, 192], [292, 144], [436, 48]])
    expect(container.querySelector('.chart-line')).not.toBeInTheDocument()
  })

  it('draws a bar solid where its state has most of a bucket, and pale where another state has', () => {
    const { container } = show({ series: TEXT })
    // OFF is pale in bucket 5 (0.4 of it; ON has 0.6) and solid again from bucket 8 (0.8 of it), where ON is pale
    expect(bars(container).map((bar) => bar.pale)).toEqual([false, true, false, false, true])
  })

  it('never draws two states solid over the same bucket', () => {
    const { container } = show({ series: TEXT })
    const solid = bars(container).filter((bar) => !bar.pale)
    for (let bucket = 0; bucket < 12; bucket++) {
      const middle = 52 + bucket * 48 + 24
      expect(solid.filter((bar) => bar.x <= middle && middle < bar.x + bar.width)).toHaveLength(1)
    }
  })

  it('makes every bar as high as the others, however short the state is', () => {
    const { container } = show({ series: { ...TEXT, states: { ...VALVE, spans: [[[0, 11, 0.999]], [[5, 5, 0.001]]] } } })
    const [off, on] = bars(container)
    expect(on.height).toBe(off.height)
    expect([off.pale, on.pale]).toEqual([false, true])
  })

  it('leaves the row of a state empty where the stream is in another one', () => {
    const { container } = show({ series: TEXT })
    const off = bars(container).slice(0, 3)
    // buckets 6 and 7 (x = 340 to 436) are all ON: no bar of OFF reaches into them
    expect(off.some((bar) => bar.x < 436 && bar.x + bar.width > 340)).toBe(false)
  })

  it('draws a state that is seen only briefly wide enough to be seen', () => {
    // 412 buckets in the plot's 576 pixels: one bucket is under 2 pixels wide
    const { container } = show({ series: { ...TEXT, states: { ...VALVE, spans: [[[0, 411, 1]], [[5, 5, 1]]] } }, period: { ...PERIOD, end: PERIOD.start + 412 * 300_000 } })
    expect(Math.min(...bars(container).map((bar) => bar.width))).toBe(2)
  })

  it('reads out the newest state of a stream of text while no time is pointed at', () => {
    show({ series: TEXT })
    expect(chart().getByRole('status')).toHaveTextContent(/^OFF \d{4}-\d\d-\d\d \d\d:\d\d$/)
  })

  it('reads out the one state the stream is in for most of the bucket pointed at, and marks its row', () => {
    const { container } = show({ series: TEXT, hover: at('15:25') }) // a bucket that is 0.6 ON and 0.4 OFF
    expect(chart().getByRole('status')).toHaveTextContent(/^ON \d{4}/)
    expect([...container.querySelectorAll('.chart-lane--at')].map((lane) => lane.textContent)).toEqual(['ON'])
    expect(container.querySelector('.chart-crosshair')).toBeInTheDocument()
  })

  it('reads out the larger of two states also where it is the one that ends in the bucket', () => {
    const { container } = show({ series: TEXT, hover: at('15:40') }) // a bucket that is 0.2 ON and 0.8 OFF
    expect(chart().getByRole('status')).toHaveTextContent(/^OFF \d{4}/)
    expect([...container.querySelectorAll('.chart-lane--at')].map((lane) => lane.textContent)).toEqual(['OFF'])
  })

  it('reads out the state where the bucket pointed at has one', () => {
    show({ series: TEXT, hover: at('15:30') })
    expect(chart().getByRole('status')).toHaveTextContent(/^ON \d{4}/)
  })

  it('says so when the time pointed at is past the readings of a stream of text', () => {
    show({ series: TEXT, hover: at('16:00') })
    expect(chart().getByRole('status')).toHaveTextContent(/^no reading/)
  })

  it('steps through the changes of state with the arrow keys', async () => {
    const user = userEvent.setup()
    const { onHover } = show({ series: TEXT })
    drawing().focus()
    await user.keyboard('{ArrowLeft}')
    expect(onHover).toHaveBeenLastCalledWith(at('15:40')) // the bucket the newest state begins in
  })

  it('steps to the change of state before or after the time pointed at', async () => {
    const user = userEvent.setup()
    const { onHover } = show({ series: TEXT, hover: at('15:30') })
    drawing().focus()
    await user.keyboard('{ArrowLeft}')
    expect(onHover).toHaveBeenLastCalledWith(at('15:25'))
    await user.keyboard('{ArrowRight}')
    expect(onHover).toHaveBeenLastCalledWith(at('15:40'))
  })

  it('zooms into a stretch dragged over in a stream of text, too', () => {
    const { onZoom } = show({ series: TEXT })
    drag(196, 484)
    expectStretch(onZoom.mock.calls[0], '15:15', '15:45')
  })

  it('cuts the name of a state that is too long for the margin, and keeps the whole name for the pointer', () => {
    const { container } = show({ series: { ...TEXT, states: { ...VALVE, names: ['Manual Control', 'Run'] } } })
    const [lane] = container.querySelectorAll('.chart-lane')
    expect(lane.querySelector('title')).toHaveTextContent('Manual Control')
    expect(lane.textContent).toBe('Manua' + String.fromCharCode(0x2026) + 'Manual Control') // the label, then the title
  })

  it('starts the plot further right when given a wider left margin, which leaves room for a long name', () => {
    const { container } = show({ series: { ...TEXT, states: { ...VALVE, names: ['Manual Control', 'Run'] } }, left: 110 })
    expect(container.querySelector('.chart-lane')!.textContent).toBe('Manual Control')
    expect(Number(container.querySelector('.chart-run')!.getAttribute('x'))).toBeCloseTo(110)
  })

  it('starts the plot of a line at the same left margin', () => {
    const { container } = show({ left: 110 })
    expect(container.querySelector('.chart-grid')).toHaveAttribute('x1', '110')
  })

  it('draws a stream that has numbers and text as what fills more of the range, and says that it has the other', () => {
    const { container } = show({ series: { ...LINE, states: VALVE } }) // 3 buckets of numbers, 12 of text
    expect(container.querySelectorAll('.chart-lane')).toHaveLength(2)
    expect(container.querySelector('.chart-line')).not.toBeInTheDocument()
    expect(chart().getByText('+ numbers')).toHaveAttribute('title', 'Also has numbers in this range, which are not drawn')
  })

  it('draws the numbers of a stream with a stray text reading, and says which text it has', () => {
    const { container } = show({ series: { ...LINE, states: { ...VALVE, names: ['LOW'], spans: [[[3, 3, 1]]] } } })
    expect(container.querySelector('.chart-line')).toBeInTheDocument()
    expect(container.querySelectorAll('.chart-lane')).toHaveLength(0)
    expect(chart().getByText('+ text: LOW')).toHaveAttribute('title', 'Also has text readings in this range (LOW), which are not drawn')
    expect(chart().getByRole('status')).toHaveTextContent(/^3\.5 PPM/)
  })

  it('says nothing more about a stream that has only numbers, or only text', () => {
    show()
    expect(chart().queryByText(/^\+ /)).not.toBeInTheDocument()
  })

  it('says that the range has no readings, in place of the drawing', () => {
    show({ series: { point: 'plant:toc', times: [], values: [], states: null } })
    expect(chart().getByText('No readings in this range.')).toBeInTheDocument()
    expect(chart().queryByRole('img')).not.toBeInTheDocument()
    expect(chart().getByRole('status')).toBeEmptyDOMElement()
  })

  it('says that the readings are being read until they arrive', () => {
    show({ series: undefined })
    expect(chart().getByText('Loading…')).toBeInTheDocument()
    expect(chart().queryByRole('img')).not.toBeInTheDocument()
  })

  it('fades while its readings are out of date', () => {
    show({ stale: true })
    expect(screen.getByRole('figure', { name: 'Inlet TOC' })).toHaveClass('series-chart--stale')
  })

  it('draws a stream that never changes as a level line', () => {
    const { container } = show({ series: { ...LINE, values: [0, 0, 0] } })
    const numbers = container.querySelector('.chart-line')!.getAttribute('d')!.match(/-?\d+(\.\d+)?/g)!.map(Number)
    expect(numbers.every(Number.isFinite)).toBe(true)
    expect(chart().getByRole('status')).toHaveTextContent(/^0 PPM/)
  })

  it('draws its values on the scale it is given, to be compared with another chart', () => {
    const ticks = (container: HTMLElement) => [...container.querySelectorAll('.chart-axis text, svg text')].map((text) => text.textContent)
    const own = ticks(show().container)
    cleanup()
    const shared = ticks(show({ scale: [0, 100] }).container)
    expect(own).not.toContain('100')
    expect(shared).toContain('100')
  })

  it('says when its values are from an analyzer that places share', () => {
    show({ series: { ...LINE, shared: { label: 'TOC analyzer', since: '2026-08-13T00:00:00+00:00' } } })
    expect(chart().getByText('shared analyzer, while on this place')).toHaveAttribute('title', expect.stringContaining('(TOC analyzer)'))
  })

  it('has a button that takes it off the plot', async () => {
    const { onRemove } = show()
    await userEvent.click(chart().getByRole('button', { name: 'Remove Inlet TOC from the plot' }))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })
})
