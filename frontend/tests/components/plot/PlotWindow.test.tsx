import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { SeriesResponse, Stream } from '../../../src/api/types'
import PlotWindow from '../../../src/components/plot/PlotWindow'
import { marginFor, toBoxTime } from '../../../src/components/plot/chart'
import { CPU, PUMP_STATE } from '../../support/fixtures'
import { mockFetch, requestBodies } from '../../support/mockFetch'

const SERIES = 'POST /api/streams/series'
const START = '2026-12-14T16:00:00+00:00'
const END = '2026-12-15T16:03:14+00:00'
// What the backend answers: one bucket for every stream asked for, over the day before the newest reading
const answer = ({ points }: { points: string[] }): SeriesResponse => ({
  start: START,
  end: END,
  every_seconds: 300,
  aggregate: 'mean',
  series: points.map((point) => ({ point, times: ['2026-12-15T16:00:00+00:00'], values: [15.5], states: null })),
})
const TOC: Stream = { ...PUMP_STATE, point: 'plant:toc', label: 'Inlet TOC', unit: 'unit:PPM', host_label: 'Feed pipe' }

describe('PlotWindow', () => {
  const open = (streams: Stream[], onRemove = vi.fn()) => {
    const fetchMock = mockFetch({ [SERIES]: (body) => ({ body: answer(body as { points: string[] }) }) })
    render(<PlotWindow streams={streams} onRemove={onRemove} />)
    return { fetchMock, onRemove, user: userEvent.setup() }
  }
  const plot = () => within(screen.getByRole('region', { name: 'Plot' }))
  const charts = () => plot().queryAllByRole('figure').map((figure) => figure.getAttribute('aria-label'))
  const range = (name: string) => within(plot().getByRole('group', { name: 'Range' })).getByRole('button', { name })
  const pressed = () => within(plot().getByRole('group', { name: 'Range' })).queryAllByRole('button', { pressed: true }).map((button) => button.textContent)
  const box = (name: 'From' | 'To') => plot().getByLabelText(name) as HTMLInputElement
  // typing in a date-and-time box is not simulated well, so the tests set its text in one go
  const setBox = (name: 'From' | 'To', value: string) => fireEvent.change(box(name), { target: { value } })
  const asked = (fetchMock: ReturnType<typeof mockFetch>) => requestBodies(fetchMock, SERIES)
  // A drag across the chart of a stream, from one x to another. A chart is 640 wide in the tests, and its plot runs
  // from x = 52 to x = 628: that is the day from START to END.
  const drag = (name: string, from: number, to: number, letGo = true) => {
    const drawing = within(plot().getByRole('figure', { name })).getByRole('img')
    fireEvent.pointerDown(drawing, { clientX: from, button: 0 })
    fireEvent.pointerMove(drawing, { clientX: to })
    if (letGo) fireEvent.pointerUp(drawing, { clientX: to })
  }
  const undo = () => plot().getByRole('button', { name: 'Undo zoom' })
  const reset = () => plot().getByRole('button', { name: 'Reset zoom' })

  it('asks to pick a stream, and asks the backend nothing, while none is picked', async () => {
    const { fetchMock } = open([])
    expect(plot().getByText(/Pick a stream in the list/)).toBeInTheDocument()
    expect(charts()).toEqual([])
    await new Promise((done) => setTimeout(done, 400)) // longer than the wait before a request is sent
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('has a chart per picked stream, in the order they are given, and asks for all their readings at once', async () => {
    const { fetchMock } = open([TOC, CPU])
    expect(charts()).toEqual(['Inlet TOC', 'CPU usage'])
    expect(await plot().findAllByRole('img')).toHaveLength(2)
    // the points go sorted, so that the same streams in another order ask the same thing
    expect(asked(fetchMock)).toEqual([{ points: ['ns1:cpu_percent', 'plant:toc'], range: 'day' }])
  })

  it('names each chart after its stream, with its equipment, and reads out its newest value with its unit', async () => {
    open([TOC])
    const chart = within(plot().getByRole('figure', { name: 'Inlet TOC' }))
    expect(chart.getByText('Feed pipe')).toBeInTheDocument()
    await chart.findByRole('img')
    expect(chart.getByRole('status')).toHaveTextContent(/^15\.5 PPM/)
  })

  it('draws a stream whose readings are text as rows of states, beside the lines of the others', async () => {
    mockFetch({
      [SERIES]: (body) => {
        const { series, ...rest } = answer(body as { points: string[] })
        const states = { names: ['OFF', 'ON'], spans: [[[0, 288, 1]], [[100, 102, 1]]], newest: 'OFF', until: END, cut: null }
        return { body: { ...rest, series: series.map((line) => (line.point === 'plant:toc' ? { ...line, times: [], values: [], states } : line)) } }
      },
    })
    render(<PlotWindow streams={[TOC, CPU]} onRemove={() => {}} />)
    const valve = within(plot().getByRole('figure', { name: 'Inlet TOC' }))
    expect(await valve.findByRole('img')).toHaveAccessibleName('Inlet TOC: states OFF, ON')
    expect(valve.getByRole('status')).toHaveTextContent(/^OFF /)
    expect(within(plot().getByRole('figure', { name: 'CPU usage' })).getByRole('status')).toHaveTextContent(/^15\.5 /)
    // with a chart of states on the plot, the remark under the buttons also says what a pale bar is
    expect(plot().getByText('Each point is the mean of 5 minutes. A pale bar is a state held for the smaller part of that time. Drag across a chart to zoom in.')).toBeInTheDocument()
  })

  it('gives every chart the left margin the longest name of a state needs, so that their times stay in line', async () => {
    mockFetch({
      [SERIES]: (body) => {
        const { series, ...rest } = answer(body as { points: string[] })
        const states = { names: ['Manual Control', 'Run'], spans: [[[0, 288, 1]], [[100, 102, 1]]], newest: 'Run', until: END, cut: null }
        return { body: { ...rest, series: series.map((line) => (line.point === 'plant:toc' ? { ...line, times: [], values: [], states } : line)) } }
      },
    })
    const { container } = render(<PlotWindow streams={[TOC, CPU]} onRemove={() => {}} />)
    await plot().findAllByRole('img')
    expect(container.querySelector('.chart-lane')!.textContent).toBe('Manual Control')
    // every line across a plot starts at its left edge: the rows of the states and the grid of the line alike
    const lefts = new Set([...container.querySelectorAll('.chart-grid')].map((line) => line.getAttribute('x1')))
    expect([...lefts]).toEqual([String(marginFor('Manual Control'.length))])
  })

  it('leaves the equipment out where the name of the stream already says it', () => {
    open([{ ...TOC, label: 'Feed pipe TOC' }, { ...TOC, point: 'plant:toc-2', label: 'Outlet TOC', host: 'plant:outlet', host_label: null }])
    expect(within(plot().getByRole('figure', { name: 'Feed pipe TOC' })).queryByText('Feed pipe')).not.toBeInTheDocument()
    expect(within(plot().getByRole('figure', { name: 'Outlet TOC' })).queryByText('outlet')).not.toBeInTheDocument() // equipment with no label goes by its name
    expect(within(plot().getByRole('figure', { name: 'Outlet TOC' })).queryByText('Feed pipe')).not.toBeInTheDocument()
  })

  it('shows the last day at first, and another range once its button is clicked', async () => {
    const { fetchMock, user } = open([TOC])
    expect(pressed()).toEqual(['Day'])
    await plot().findByRole('img')
    await user.click(range('Year'))
    expect(pressed()).toEqual(['Year'])
    await vi.waitFor(() => expect(asked(fetchMock)).toEqual([{ points: ['plant:toc'], range: 'day' }, { points: ['plant:toc'], range: 'year' }]))
  })

  it('says what a point of a line is', async () => {
    open([TOC])
    expect(await plot().findByText('Each point is the mean of 5 minutes. Drag across a chart to zoom in.')).toBeInTheDocument()
  })

  it('zooms into the stretch of time dragged over in a chart: From and To take it, widened to whole minutes', async () => {
    const { fetchMock } = open([TOC])
    await plot().findByRole('img')
    drag('Inlet TOC', 196, 484) // from a quarter of the day (22:00:48 UTC) to three quarters of it (10:02:25 UTC)
    expect(pressed()).toEqual([])
    expect(box('From')).toHaveValue(toBoxTime(Date.parse('2026-12-14T22:00:00Z')))
    expect(box('To')).toHaveValue(toBoxTime(Date.parse('2026-12-15T10:03:00Z')))
    await vi.waitFor(() => expect(asked(fetchMock).at(-1)).toEqual({ points: ['plant:toc'], start: '2026-12-14T22:00:00.000Z', end: '2026-12-15T10:03:00.000Z' }))
  })

  it('marks the stretch being dragged over in every chart, until the pointer is let go', async () => {
    open([TOC, CPU])
    await plot().findAllByRole('img')
    const bands = () => plot().getAllByRole('figure').map((figure) => figure.querySelector('.chart-band') !== null)
    expect(bands()).toEqual([false, false])
    drag('Inlet TOC', 196, 484, false)
    expect(bands()).toEqual([true, true])
    fireEvent.pointerUp(within(plot().getByRole('figure', { name: 'Inlet TOC' })).getByRole('img'), { clientX: 484 })
    expect(bands()).toEqual([false, false])
  })

  it('leaves the range alone on a click in a chart', async () => {
    const { fetchMock } = open([TOC])
    await plot().findByRole('img')
    drag('Inlet TOC', 340, 340)
    expect(pressed()).toEqual(['Day'])
    expect(undo()).toBeDisabled()
    await new Promise((done) => setTimeout(done, 400))
    expect(asked(fetchMock)).toHaveLength(1)
  })

  it('goes back one zoom at a time with Undo zoom, down to the range it started from', async () => {
    const { fetchMock, user } = open([TOC])
    await plot().findByRole('img')
    expect(undo()).toBeDisabled() // nothing to undo yet
    drag('Inlet TOC', 196, 484)
    drag('Inlet TOC', 340, 484)
    const second = box('From').value
    expect(second).toBe(toBoxTime(Date.parse('2026-12-15T04:01:00Z'))) // the middle of the day, 04:01:37 UTC
    await user.click(undo())
    expect(box('From')).toHaveValue(toBoxTime(Date.parse('2026-12-14T22:00:00Z'))) // the first zoom again
    expect(pressed()).toEqual([])
    await user.click(undo())
    expect(pressed()).toEqual(['Day'])
    expect(undo()).toBeDisabled()
    await vi.waitFor(() => expect(asked(fetchMock).at(-1)).toEqual({ points: ['plant:toc'], range: 'day' }))
  })

  it('goes back to where the zooming started in one go with Reset zoom, the button after Undo zoom', async () => {
    const { fetchMock, user } = open([TOC])
    await plot().findByRole('img')
    const buttons = plot().getAllByRole('button').map((button) => button.textContent)
    expect(buttons.indexOf('Reset zoom')).toBe(buttons.indexOf('Undo zoom') + 1)
    expect(reset()).toBeDisabled() // not zoomed in yet
    drag('Inlet TOC', 196, 484)
    drag('Inlet TOC', 340, 484)
    expect(reset()).toBeEnabled()
    await user.click(reset())
    expect(pressed()).toEqual(['Day'])
    expect(reset()).toBeDisabled()
    expect(undo()).toBeDisabled() // and no zoom is left to undo
    await vi.waitFor(() => expect(asked(fetchMock).at(-1)).toEqual({ points: ['plant:toc'], range: 'day' }))
  })

  it('resets to the range the zooming started from, whichever it is', async () => {
    const { user } = open([TOC])
    await plot().findByRole('img')
    await user.click(range('Week'))
    drag('Inlet TOC', 196, 484)
    drag('Inlet TOC', 340, 484)
    await user.click(reset())
    expect(pressed()).toEqual(['Week'])
  })

  it('does not count a zoom into the stretch it already shows', async () => {
    const { user } = open([TOC])
    await plot().findByRole('img')
    drag('Inlet TOC', 196, 484)
    drag('Inlet TOC', 196, 484) // the same stretch again
    await user.click(undo())
    expect(pressed()).toEqual(['Day']) // one Undo was enough
    expect(undo()).toBeDisabled()
  })

  it('has no zoom left to undo once a range is clicked or a box is changed', async () => {
    const { user } = open([TOC])
    await plot().findByRole('img')
    drag('Inlet TOC', 196, 484)
    await user.click(range('Week'))
    expect(undo()).toBeDisabled()
    expect(reset()).toBeDisabled()
    drag('Inlet TOC', 196, 484)
    expect(undo()).toBeEnabled()
    setBox('To', '2026-12-15T09:00')
    expect(undo()).toBeDisabled()
    expect(reset()).toBeDisabled()
  })

  it('shows in the From and To boxes the stretch of time a range turned out to be', async () => {
    open([TOC])
    expect(box('From')).toHaveValue('') // not known before the backend has answered
    await plot().findByRole('img')
    expect(box('From')).toHaveValue(toBoxTime(Date.parse(START)))
    expect(box('To')).toHaveValue(toBoxTime(Date.parse(END)))
  })

  it('plots the time between From and To once one of them is changed, and no range is pressed then', async () => {
    const { fetchMock } = open([TOC])
    await plot().findByRole('img')
    setBox('From', '2026-12-01T00:00')
    expect(pressed()).toEqual([])
    expect(box('From')).toHaveValue('2026-12-01T00:00')
    expect(box('To')).toHaveValue(toBoxTime(Date.parse(END))) // the other box keeps what it showed
    const window = { start: new Date('2026-12-01T00:00').toISOString(), end: new Date(toBoxTime(Date.parse(END))).toISOString() }
    await vi.waitFor(() => expect(asked(fetchMock)).toEqual([{ points: ['plant:toc'], range: 'day' }, { points: ['plant:toc'], ...window }]))
    setBox('To', '2026-12-04T12:30')
    await vi.waitFor(() => expect(asked(fetchMock).at(-1)).toEqual({ points: ['plant:toc'], start: window.start, end: new Date('2026-12-04T12:30').toISOString() }))
  })

  it('asks nothing while From is not before To, and says so', async () => {
    const { fetchMock } = open([TOC])
    await plot().findByRole('img')
    setBox('From', '2027-01-01T00:00') // after the To box
    expect(plot().getByText('From must be before To.')).toBeInTheDocument()
    await new Promise((done) => setTimeout(done, 400))
    expect(asked(fetchMock)).toHaveLength(1)
    setBox('From', '2026-12-01T00:00')
    expect(plot().queryByText('From must be before To.')).not.toBeInTheDocument()
  })

  it('asks nothing while a box is empty', async () => {
    const { fetchMock } = open([TOC])
    await plot().findByRole('img')
    setBox('To', '')
    expect(plot().queryByText('From must be before To.')).not.toBeInTheDocument()
    await new Promise((done) => setTimeout(done, 400))
    expect(asked(fetchMock)).toHaveLength(1)
  })

  it('goes back to a range when its button is clicked', async () => {
    const { fetchMock, user } = open([TOC])
    await plot().findByRole('img')
    setBox('From', '2026-12-01T00:00')
    await user.click(range('Week'))
    expect(pressed()).toEqual(['Week'])
    await vi.waitFor(() => expect(asked(fetchMock).at(-1)).toEqual({ points: ['plant:toc'], range: 'week' }))
    expect(box('From')).toHaveValue(toBoxTime(Date.parse(START))) // the stretch of time of the answer again
  })

  it('keeps the lines it has, faded, while another range is being read', async () => {
    let requests = 0
    mockFetch({ [SERIES]: (body) => (requests++ === 0 ? { body: answer(body as { points: string[] }) } : new Promise(() => {})) }) // the second request never answers
    render(<PlotWindow streams={[TOC]} onRemove={() => {}} />)
    await plot().findByRole('img')
    expect(plot().getByRole('figure', { name: 'Inlet TOC' })).not.toHaveClass('series-chart--stale')
    await userEvent.click(range('Week'))
    expect(plot().getByRole('figure', { name: 'Inlet TOC' })).toHaveClass('series-chart--stale')
    expect(plot().getByRole('img')).toBeInTheDocument()
  })

  it("shows the backend's reason when the readings cannot be read, in place of the charts", async () => {
    mockFetch({ [SERIES]: { status: 501, body: { detail: 'This Acquirium server cannot summarize readings over time' } } })
    render(<PlotWindow streams={[TOC]} onRemove={() => {}} />)
    expect(await plot().findByText('This Acquirium server cannot summarize readings over time')).toBeInTheDocument()
    expect(charts()).toEqual([])
  })

  it("takes a stream off through its chart's button", async () => {
    const { onRemove, user } = open([TOC, CPU])
    await user.click(plot().getByRole('button', { name: 'Remove CPU usage from the plot' }))
    expect(onRemove).toHaveBeenCalledWith('ns1:cpu_percent')
  })
})
