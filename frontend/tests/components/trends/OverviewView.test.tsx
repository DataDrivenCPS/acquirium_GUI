import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OverviewResponse } from '../../../src/api/types'
import { setClock } from '../../../src/clock'
import OverviewView from '../../../src/components/trends/OverviewView'
import { mockFetch, requestBodies } from '../../support/mockFetch'
import { OUTAGE } from '../../support/site'

const AT = '2026-09-10T12:00:00+00:00'
const curve: [string, number][] = [['2026-09-10T10:00:00+00:00', 5], ['2026-09-10T11:00:00+00:00', 0.1]]
const PLANT: OverviewResponse = {
  at: AT,
  days: 7,
  days_old: 0,
  events: [
    { ...OUTAGE, id: 'now', label: 'Influent shut off', start: '2026-09-09T12:00:00+00:00', end: AT, on: true },
    { ...OUTAGE, id: 'then', label: 'Running on battery', on: false },
  ],
  parts: [
    {
      label: 'Filter',
      states: [
        { point: 'p:filter', label: 'Filter state', unit: null, state: 'Manual Control', since: '2026-09-09T12:00:00+00:00', longer: false },
        { point: 'p:power', label: 'Power', unit: null, state: 'AC', since: '2026-08-11T12:00:00+00:00', longer: true },
        { point: 'p:spare', label: 'Spare', unit: null, state: null, since: null, longer: false },
      ],
      values: [
        { point: 'p:flow', label: 'Flow', unit: 'GPM', value: 0.1234567, time: AT, late: false, still: false, curve },
        { point: 'p:toc', label: 'TOC', unit: 'ppm', value: 20, time: '2026-01-27T11:00:00+00:00', late: true, still: false, curve: [] },
        { point: 'p:ph', label: 'pH', unit: null, value: 7, time: AT, late: false, still: true, curve },
      ],
    },
  ],
}

const row = (name: RegExp) => screen.getByRole('row', { name })
const open = async (plant: OverviewResponse = PLANT) => {
  const fetchMock = mockFetch({ 'POST /api/overview': { body: plant } })
  const [onPlot, onEvents] = [vi.fn(), vi.fn()]
  render(<OverviewView onPlot={onPlot} onEvents={onEvents} />)
  await screen.findByText(/^The plant at/)
  return { fetchMock, onPlot, onEvents, user: userEvent.setup() }
}

describe('OverviewView', () => {
  beforeEach(() => setClock('UTC', 'SCADA clock'))
  afterEach(() => setClock(null, ''))

  it('shows each part with its states, how long they have lasted, and its values with their curve', async () => {
    await open()
    expect(screen.getByText(/^The plant at/)).toHaveTextContent('The plant at 2026-09-10 12:00 (SCADA clock), the newest reading')
    expect(screen.getByRole('region', { name: 'Filter' })).toBeInTheDocument()
    expect(row(/Filter state/)).toHaveTextContent('Filter stateManual Control1 d')
    expect(row(/Power/)).toHaveTextContent('PowerACover 30 d')
    expect(row(/Spare/)).toHaveTextContent('Spareno reading')
    expect(row(/Flow/)).toHaveTextContent('0.1235 GPM')
    expect(within(row(/Flow/)).getByRole('img', { name: 'Flow over the day before' })).toBeInTheDocument()
  })

  it('says why a value is not to be trusted, in place of its curve', async () => {
    await open()
    expect(row(/TOC/)).toHaveTextContent('TOClast read 2026-01-2720 ppm')
    expect(row(/pH/)).toHaveTextContent('pHsame all day7')
    expect(within(row(/pH/)).queryByRole('img')).not.toBeInTheDocument()
  })

  it('has a button for each alarm that is on, and one for what happened before', async () => {
    const { user, onEvents } = await open()
    const alarms = within(screen.getByRole('region', { name: 'Alarms' }))
    await user.click(alarms.getByRole('button', { name: /Influent shut off for 1 d/ }))
    expect(onEvents).toHaveBeenLastCalledWith(Date.parse(AT), 7, PLANT.events[0])
    await user.click(alarms.getByRole('button', { name: '1 more in the 7 days before' }))
    expect(onEvents).toHaveBeenLastCalledWith(Date.parse(AT), 7)
  })

  it('says so when no alarm is on', async () => {
    await open({ ...PLANT, events: [] })
    expect(screen.getByRole('region', { name: 'Alarms' })).toHaveTextContent('✓ No alarm is on.Nothing else in the 7 days before')
  })

  it('plots one signal, or everything of a part, up to the moment shown', async () => {
    const { user, onPlot } = await open()
    await user.click(screen.getByRole('button', { name: 'Flow' }))
    expect(onPlot).toHaveBeenLastCalledWith(['p:flow'], Date.parse(AT))
    await user.click(screen.getByRole('button', { name: 'Plot' }))
    expect(onPlot).toHaveBeenLastCalledWith(['p:filter', 'p:power', 'p:spare', 'p:flow', 'p:toc', 'p:ph'], Date.parse(AT))
  })

  it('warns when the newest reading is old', async () => {
    await open({ ...PLANT, days_old: 22 })
    expect(screen.getByText(/^The plant at/)).toHaveTextContent('Nothing has arrived for 22 days.')
  })

  it('shows the plant as it was: a day earlier, at a time that is typed, and back at the newest reading', async () => {
    const { user, fetchMock } = await open()
    expect(screen.getByRole('button', { name: 'A day later' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'A day earlier' }))
    await vi.waitFor(() => expect(requestBodies(fetchMock, 'POST /api/overview').at(-1)).toEqual({ at: '2026-09-09T12:00:00.000Z' }))
    expect(screen.getByRole('button', { name: 'Newest reading' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByLabelText('As it was on')).toHaveValue('2026-09-09T12:00')
    await user.click(screen.getByRole('button', { name: 'Newest reading' }))
    await vi.waitFor(() => expect(requestBodies(fetchMock, 'POST /api/overview').at(-1)).toEqual({ at: null }))
  })

  it('shows what is wrong when the backend cannot say', async () => {
    mockFetch({ 'POST /api/overview': { status: 502, body: { detail: 'Acquirium could not read the time series' } } })
    render(<OverviewView onPlot={vi.fn()} onEvents={vi.fn()} />)
    expect(await screen.findByText(/could not read the time series/)).toBeInTheDocument()
  })
})
