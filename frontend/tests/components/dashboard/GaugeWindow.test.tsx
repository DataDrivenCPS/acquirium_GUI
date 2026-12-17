import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { SeriesResponse, Stream } from '../../../src/api/types'
import type { KeptGauge } from '../../../src/components/dashboard/dashboards'
import GaugeWindow from '../../../src/components/dashboard/GaugeWindow'
import { CPU, PUMP_STATE } from '../../support/fixtures'
import { mockFetch, requestBodies } from '../../support/mockFetch'

const SERIES = 'POST /api/streams/series'
// What the backend answers: three buckets for every stream asked for, with means of 5, 15 and 10
const answer = ({ points }: { points: string[] }): SeriesResponse => ({
  start: '2026-12-08T16:00:00+00:00',
  end: '2026-12-15T16:03:14+00:00',
  every_seconds: 1800,
  aggregate: 'mean',
  series: points.map((point) => ({ point, times: ['2026-12-15T15:00:00+00:00', '2026-12-15T15:30:00+00:00', '2026-12-15T16:00:00+00:00'], values: [5, 15, 10], states: null })),
})
const TOC: Stream = { ...CPU, point: 'plant:toc', label: 'Inlet TOC', unit: 'unit:PPM', host: 'plant:pipe', host_label: 'Feed pipe', latest_value: 7.5 }
const LOAD: Stream = { ...CPU, label: 'CPU usage', latest_value: 42 }
const PUMP: Stream = { ...PUMP_STATE, label: 'Pump state', latest_value: 'ON' }
const ALL: KeptGauge[] = [{ point: 'plant:toc' }, { point: LOAD.point }, { point: PUMP.point }]

// The gauges of a dashboard: one per stream that was added as a gauge, on its newest reading
describe('GaugeWindow', () => {
  const open = (gauges: KeptGauge[] = ALL, props: Partial<Parameters<typeof GaugeWindow>[0]> = {}) => {
    const fetchMock = mockFetch({ [SERIES]: (body) => ({ body: answer(body as { points: string[] }) }) })
    const on = { onRemove: vi.fn(), onLimits: vi.fn() }
    render(<GaugeWindow gauges={gauges} streams={[LOAD, TOC, PUMP]} pending={false} {...on} {...props} />)
    return { fetchMock, ...on }
  }
  const block = () => within(screen.getByRole('region', { name: 'Gauges' }))
  const meter = (name: string) => block().getByRole('meter', { name })

  it('has a gauge per kept stream, in the order they were added, each on the newest reading of its stream', () => {
    open()
    expect(block().getAllByRole('figure').map((figure) => figure.getAttribute('aria-label'))).toEqual(['Inlet TOC', 'CPU usage', 'Pump state'])
    expect(meter('Inlet TOC')).toHaveAttribute('aria-valuenow', '7.5')
    expect(meter('CPU usage')).toHaveAttribute('aria-valuenow', '42')
    expect(within(block().getByRole('figure', { name: 'Pump state' })).getByText('ON')).toBeInTheDocument()
    expect(within(block().getByRole('figure', { name: 'Inlet TOC' })).getByText('Feed pipe')).toBeInTheDocument()
  })

  it('runs a gauge without limits from the lowest to the highest value of the last week, widened to the newest reading', async () => {
    const { fetchMock } = open()
    await vi.waitFor(() => expect(meter('Inlet TOC')).toHaveAttribute('aria-valuemax', '15'))
    expect(meter('Inlet TOC')).toHaveAttribute('aria-valuemin', '5')
    expect(meter('CPU usage')).toHaveAttribute('aria-valuemax', '42')
    expect(requestBodies(fetchMock, SERIES)[0]).toEqual({ points: [LOAD.point, PUMP.point, 'plant:toc'].sort(), range: 'week' })
    expect(block().getByText(/from the lowest to the highest value of the last week/)).toBeInTheDocument()
  })

  it('runs a gauge between the limits that are set for it, at once', async () => {
    open([{ point: 'plant:toc', low: 0, high: 20 }, { point: LOAD.point, high: 100 }])
    expect(meter('Inlet TOC')).toHaveAttribute('aria-valuemin', '0') // before the history is in
    expect(meter('Inlet TOC')).toHaveAttribute('aria-valuemax', '20')
    await vi.waitFor(() => expect(meter('CPU usage')).toHaveAttribute('aria-valuemax', '100'))
    expect(meter('CPU usage')).toHaveAttribute('aria-valuemin', '5') // the end that is not set, from the history
  })

  it('tells which gauge to take off, and which limits to set for which', async () => {
    const { onRemove, onLimits } = open()
    const user = userEvent.setup()
    await user.click(block().getByRole('button', { name: 'Remove the gauge of CPU usage' }))
    expect(onRemove).toHaveBeenCalledWith(LOAD.point)
    await user.click(block().getByRole('button', { name: 'Limits of Inlet TOC' }))
    await user.type(block().getByRole('spinbutton', { name: 'High limit of Inlet TOC' }), '20{Enter}')
    expect(onLimits).toHaveBeenCalledWith('plant:toc', { high: 20 })
  })

  it('reads the history again each time the refresh rate has passed', async () => {
    vi.useFakeTimers()
    const { fetchMock } = open()
    const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    await advance(300)
    expect(requestBodies(fetchMock, SERIES)).toHaveLength(1)
    await advance(3000) // the refresh rate until the settings say another
    expect(requestBodies(fetchMock, SERIES)).toHaveLength(2)
  })

  it('shows the state the history ends in for a stream of text that the list of streams has no reading for', async () => {
    const states = { names: ['OFF', 'ON'], spans: [[[0, 1, 1]], [[2, 2, 1]]] as [number, number, number][][], newest: 'ON', until: '2026-12-15T16:03:14+00:00', cut: null }
    mockFetch({
      [SERIES]: (body) => {
        const whole = answer(body as { points: string[] })
        return { body: { ...whole, series: whole.series.map((line) => ({ ...line, times: [], values: [], states })) } }
      },
    })
    render(<GaugeWindow gauges={[{ point: PUMP.point }]} streams={[{ ...PUMP, latest_value: null, latest_time: null }]} pending={false} onRemove={() => {}} onLimits={() => {}} />)
    const gauge = within(block().getByRole('figure', { name: 'Pump state' }))
    expect(gauge.getByText('No reading')).toBeInTheDocument() // until the history is in
    expect(await gauge.findByText('ON')).toBeInTheDocument()
    expect(gauge.getByText(/^\d{4}-\d\d-\d\d \d\d:\d\d$/)).toBeInTheDocument() // when that state was last read
  })

  it('waits for the newest readings while they are still being read', () => {
    open([{ point: 'plant:toc' }], { streams: [{ ...TOC, latest_value: null, latest_time: null }], pending: true })
    expect(block().queryByText('No reading')).not.toBeInTheDocument()
  })

  it('keeps the gauge of a stream that is no longer in the list, to say so and to take it off', async () => {
    const { fetchMock, onRemove } = open([{ point: 'plant:gone' }, { point: 'plant:toc' }])
    const gone = within(block().getByRole('figure', { name: 'plant:gone' }))
    expect(gone.getByText('Not in the list of streams any more')).toBeInTheDocument()
    await userEvent.click(gone.getByRole('button', { name: 'Remove the gauge of plant:gone' }))
    expect(onRemove).toHaveBeenCalledWith('plant:gone')
    await vi.waitFor(() => expect(requestBodies(fetchMock, SERIES)).toHaveLength(1))
    expect(requestBodies(fetchMock, SERIES)[0]).toEqual({ points: ['plant:toc'], range: 'week' }) // nothing is asked about it
  })
})
