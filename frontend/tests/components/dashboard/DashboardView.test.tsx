import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { SeriesResponse, Stream } from '../../../src/api/types'
import DashboardView from '../../../src/components/dashboard/DashboardView'
import type { Dashboard, Panel } from '../../../src/components/dashboard/dashboards'
import { windowBetween } from '../../../src/components/plot/chart'
import { CPU, PUMP_STATE } from '../../support/fixtures'
import { mockFetch, requestBodies } from '../../support/mockFetch'

const SERIES = 'POST /api/streams/series'
// What the backend answers: one bucket for every stream asked for
const answer = ({ points }: { points: string[] }): SeriesResponse => ({
  start: '2026-12-14T16:00:00+00:00',
  end: '2026-12-15T16:03:14+00:00',
  every_seconds: 300,
  aggregate: 'mean',
  series: points.map((point) => ({ point, times: ['2026-12-15T16:00:00+00:00'], values: [15.5], states: null })),
})
const TOC: Stream = { ...PUMP_STATE, point: 'plant:toc', label: 'Inlet TOC', unit: 'unit:PPM', host_label: 'Feed pipe' }
const TRAIN: Panel = { name: 'TOC train', points: ['plant:toc', CPU.point], choice: { range: 'week' } }
const PUMP: Panel = { name: 'Pump', points: [PUMP_STATE.point], choice: { from: '2026-12-08T05:30', to: '2026-12-08T05:50' } }
const PLANT: Dashboard = { name: 'Plant', panels: [TRAIN, PUMP], gauges: [] }
const LAB: Dashboard = { name: 'Lab', panels: [{ ...PUMP, name: 'Lab pump' }], gauges: [] }
const SPARE: Dashboard = { name: 'Spare', panels: [], gauges: [] }
const DIALS: Dashboard = { name: 'Dials', panels: [TRAIN], gauges: [{ point: CPU.point }, { point: 'plant:toc' }] }

// The Dashboard page: dashboards to switch between, each with the plots and gauges that were added to it from the
// Plot window of the Streams page
describe('DashboardView', () => {
  const open = (dashboards: Dashboard[] = [PLANT, LAB, SPARE], shown = 'Plant') => {
    const fetchMock = mockFetch({
      'GET /api/streams': { body: { source: 'live', streams: [CPU, TOC, PUMP_STATE] } },
      [SERIES]: (body) => ({ body: answer(body as { points: string[] }) }),
    })
    const on = { onOpen: vi.fn(), onCreate: vi.fn(), onDelete: vi.fn(), onRemove: vi.fn(), onRemoveGauge: vi.fn(), onLimits: vi.fn() }
    render(<DashboardView dashboards={dashboards} open={shown} {...on} />)
    return { fetchMock, ...on, user: userEvent.setup() }
  }
  const switcher = () => within(screen.getByRole('group', { name: 'Dashboards' }))
  const regions = () => screen.queryAllByRole('region').map((region) => region.getAttribute('aria-label'))
  const charts = (name: string) => within(screen.getByRole('region', { name })).getAllByRole('figure').map((figure) => figure.getAttribute('aria-label'))
  const nameBox = () => screen.getByRole('textbox', { name: 'Name for a new dashboard' })
  const create = () => screen.getByRole('button', { name: 'New dashboard' })

  it('has a button per dashboard, with the number of plots and gauges on it, and the open one pressed', () => {
    open([PLANT, LAB, SPARE, DIALS])
    expect(switcher().getAllByRole('button', { name: /^(?!Delete)/ }).map((button) => button.textContent)).toEqual(['Plant 2', 'Lab 1', 'Spare 0', 'Dials 3'])
    expect(switcher().getAllByRole('button', { pressed: true }).map((button) => button.textContent)).toEqual(['Plant 2'])
  })

  it('shows the plots of the open dashboard only, in the order they were added', async () => {
    open()
    await screen.findByRole('region', { name: 'TOC train' })
    expect(regions()).toEqual(['TOC train', 'Pump'])
  })

  it('tells which dashboard to open when its button is clicked', async () => {
    const { onOpen, user } = open()
    await user.click(switcher().getByRole('button', { name: 'Lab 1' }))
    expect(onOpen).toHaveBeenCalledWith('Lab')
  })

  it('says how to fill a dashboard while nothing is on it', () => {
    open([PLANT, SPARE], 'Spare')
    expect(screen.getByText(/Nothing on this dashboard yet/)).toBeInTheDocument()
    expect(regions()).toEqual([])
  })

  it('hands over the name typed for a new dashboard, from the button or on Enter', async () => {
    const { onCreate, user } = open()
    expect(create()).toBeDisabled() // no name yet
    await user.type(nameBox(), ' Night shift ')
    await user.click(create())
    expect(onCreate).toHaveBeenCalledWith('Night shift')
    expect(nameBox()).toHaveValue('')
    await user.type(nameBox(), 'Weekly{Enter}')
    expect(onCreate).toHaveBeenLastCalledWith('Weekly')
  })

  it('makes no second dashboard under a name that is taken', async () => {
    const { onCreate, user } = open()
    await user.type(nameBox(), 'Lab{Enter}')
    expect(create()).toBeDisabled()
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('deletes an empty dashboard at once', async () => {
    const ask = vi.fn(() => true)
    vi.stubGlobal('confirm', ask)
    const { onDelete, user } = open()
    await user.click(switcher().getByRole('button', { name: 'Delete the dashboard Spare' }))
    expect(onDelete).toHaveBeenCalledWith('Spare')
    expect(ask).not.toHaveBeenCalled()
  })

  it('asks before deleting a dashboard that has plots or gauges, and keeps it when the answer is no', async () => {
    const ask = vi.fn(() => false)
    vi.stubGlobal('confirm', ask)
    const { onDelete, user } = open([PLANT, LAB, SPARE, DIALS])
    await user.click(switcher().getByRole('button', { name: 'Delete the dashboard Dials' }))
    expect(ask).toHaveBeenLastCalledWith('Delete the dashboard "Dials" and its plot and 2 gauges?')
    await user.click(switcher().getByRole('button', { name: 'Delete the dashboard Plant' }))
    expect(ask).toHaveBeenCalledWith('Delete the dashboard "Plant" and its 2 plots?')
    expect(onDelete).not.toHaveBeenCalled()
    ask.mockReturnValue(true)
    await user.click(switcher().getByRole('button', { name: 'Delete the dashboard Lab' }))
    expect(ask).toHaveBeenLastCalledWith('Delete the dashboard "Lab" and its plot?')
    expect(onDelete).toHaveBeenCalledWith('Lab')
  })

  it('shows the gauges of the open dashboard in a block of their own, before its plots', async () => {
    open([{ ...PLANT, gauges: [{ point: CPU.point, low: 0, high: 100 }, { point: 'plant:toc' }] }])
    const gauges = within(await screen.findByRole('region', { name: 'Gauges' }))
    expect(regions()).toEqual(['Gauges', 'TOC train', 'Pump'])
    expect(gauges.getAllByRole('figure').map((figure) => figure.getAttribute('aria-label'))).toEqual(['CPU usage', 'Inlet TOC'])
    expect(gauges.getByRole('meter', { name: 'CPU usage' })).toHaveAttribute('aria-valuemax', '100')
  })

  it('has no block of gauges on a dashboard without any, and no plots on one with gauges alone', async () => {
    open([PLANT, { name: 'Dials', panels: [], gauges: [{ point: CPU.point }] }], 'Dials')
    await screen.findByRole('region', { name: 'Gauges' })
    expect(regions()).toEqual(['Gauges'])
    expect(screen.queryByText(/Nothing on this dashboard yet/)).not.toBeInTheDocument()
  })

  it('tells which gauge to take off, and which limits to set for which', async () => {
    const { onRemoveGauge, onLimits, user } = open([{ ...PLANT, gauges: [{ point: CPU.point }] }])
    const gauges = within(await screen.findByRole('region', { name: 'Gauges' }))
    await user.click(gauges.getByRole('button', { name: 'Limits of CPU usage' }))
    await user.type(gauges.getByRole('spinbutton', { name: 'Low limit of CPU usage' }), '0')
    await user.type(gauges.getByRole('spinbutton', { name: 'High limit of CPU usage' }), '100{Enter}')
    expect(onLimits).toHaveBeenCalledWith(CPU.point, { low: 0, high: 100 })
    await user.click(gauges.getByRole('button', { name: 'Remove the gauge of CPU usage' }))
    expect(onRemoveGauge).toHaveBeenCalledWith(CPU.point)
  })

  it('has a chart per stream of a plot, in the order they were kept in', async () => {
    open()
    await screen.findByRole('region', { name: 'TOC train' })
    expect(charts('TOC train')).toEqual(['Inlet TOC', 'CPU usage'])
    expect(charts('Pump')).toEqual(['Pump state'])
  })

  it('asks for each plot over the stretch of time it was kept with', async () => {
    const { fetchMock } = open()
    await vi.waitFor(() => expect(requestBodies(fetchMock, SERIES)).toHaveLength(2))
    expect(requestBodies(fetchMock, SERIES)).toEqual(
      expect.arrayContaining([
        { points: [CPU.point, 'plant:toc'].sort(), range: 'week' },
        { points: [PUMP_STATE.point], ...windowBetween('2026-12-08T05:30', '2026-12-08T05:50') },
      ]),
    )
    const pump = within(screen.getByRole('region', { name: 'Pump' }))
    expect(pump.getByLabelText('From')).toHaveValue('2026-12-08T05:30')
  })

  it('tells which plot to take off when its Remove button is clicked', async () => {
    const { onRemove, user } = open()
    const train = within(await screen.findByRole('region', { name: 'TOC train' }))
    await user.click(train.getByRole('button', { name: 'Remove TOC train from the dashboard' }))
    expect(onRemove).toHaveBeenCalledWith('TOC train')
  })

  it('leaves out a stream that is no longer in the list, and says so when none of a plot is', async () => {
    open([{ name: 'Plant', panels: [{ ...TRAIN, points: ['plant:gone', 'plant:toc'] }, { ...PUMP, points: ['plant:gone'] }], gauges: [] }])
    await screen.findByRole('region', { name: 'TOC train' })
    expect(charts('TOC train')).toEqual(['Inlet TOC'])
    expect(within(screen.getByRole('region', { name: 'Pump' })).getByText(/None of the streams of this plot/)).toBeInTheDocument()
  })
})
