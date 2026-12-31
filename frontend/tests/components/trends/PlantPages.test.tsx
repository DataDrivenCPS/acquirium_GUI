import { render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PlantEvent, Series } from '../../../src/api/types'
import { setClock } from '../../../src/clock'
import PlantPages from '../../../src/components/trends/PlantPages'
import { mockFetch, requestBodies } from '../../support/mockFetch'
import { CHECK, EVENTS, OUTAGE, PLANT, SITE } from '../../support/site'

// The backend of the test plant: every sensor reads 8 and 9 at two times, every lab stream has one result
const backend = (events: unknown = EVENTS) =>
  mockFetch({
    'GET /api/streams?readings=false': { body: { source: 'live', streams: PLANT } },
    'POST /api/streams/series': (body) => {
      const { points, start, end } = body as { points: string[]; start: string; end: string }
      const line = (point: string): Series => ({
        point, times: ['2026-09-01T08:00:00+00:00', '2026-09-01T08:05:00+00:00'], values: [8, 9], lows: [7, 8], highs: [9, 10], states: null,
        samples: point.startsWith('lab') ? [{ time: '2026-09-01T08:02:00+00:00', value: 10, below: false }] : null,
      })
      return { body: { start, end, every_seconds: 300, aggregate: 'mean', series: points.map(line) } }
    },
    'POST /api/events': { body: events },
    'POST /api/events/context': { body: { signals: [{ point: 'P', label: 'Power', unit: null, before: 'AC', during: 'BATTERY', after: 'AC' }] } },
    'POST /api/lab/check': { body: CHECK },
  })
const charts = () => screen.getAllByRole('figure').map((figure) => figure.getAttribute('aria-label'))


// The three pages with buttons in place of the sidebar's tabs
function Pages() {
  const [view, setView] = useState('trends')
  return (
    <>
      {['trends', 'alarms', 'lab'].map((id) => (
        <button key={id} id={`tab-${id}`} onClick={() => setView(id)}>{`go to ${id}`}</button>
      ))}
      <PlantPages site={SITE} view={view} onView={setView} />
    </>
  )
}
const open = (page: 'trends' | 'alarms' | 'lab' = 'trends') => {
  render(<Pages />)
  const user = userEvent.setup()
  return page === 'trends' ? Promise.resolve(user) : user.click(screen.getByRole('button', { name: `go to ${page}` })).then(() => user)
}
const page = (name: string) => within(screen.getByRole('tabpanel', { name: `go to ${name}` }))
const FLOOD: PlantEvent = { ...OUTAGE, id: 'flood@1', rule: 'flood', label: 'Flood', start: '2026-09-01T20:00:00+00:00', end: '2026-09-01T21:00:00+00:00', severity: 'info', notes: [] }

describe('the pages about the plant', () => {
  beforeEach(() => setClock('UTC', 'SCADA clock'))
  afterEach(() => setClock(null, ''))

  describe('Plant trends', () => {
    it("opens with the first view over the profile's stretch of time, with the lab results in the sensor's chart", async () => {
      const fetchMock = backend()
      await open()
      expect(await screen.findByRole('img', { name: /Influent TOC: 2 values/ })).toBeInTheDocument()
      expect(charts()).toEqual(['Influent TOC']) // the lab stream has no chart of its own
      expect(screen.getByText(/lab results/, { selector: '.chart-key' })).toBeInTheDocument()
      expect(document.querySelectorAll('.chart-lab')).toHaveLength(1)
      expect(requestBodies(fetchMock, 'POST /api/streams/series')[0]).toEqual({ points: ['INF-TOC', 'lab-toc'], start: '2026-09-01T00:00:00.000Z', end: '2026-09-02T00:00:00.000Z', spread: true })
    })

    it('puts charts of the same parameter on one scale when asked', async () => {
      backend()
      const user = await open()
      await screen.findByRole('img', { name: /Influent TOC: 2 values/ })
      const box = screen.getByRole('checkbox', { name: 'Same scale' })
      expect(box).toBeDisabled() // one chart has nothing to compare with
      await user.click(screen.getByTitle('TOC everywhere')) // the row of the picker; a ready-made view is called TOC too
      await screen.findByRole('img', { name: /BAF TOC \(lab\): 1 lab results/ })
      const top = () => [...document.querySelectorAll('figure')].map((figure) => Math.max(...[...figure.querySelectorAll('svg text')].map((text) => Number(text.textContent)).filter(Number.isFinite)))
      const own = top()
      await user.click(box)
      expect(own[0]).not.toBe(own[1])
      expect(top()[0]).toBe(top()[1])
    })

    it('has only the picker and the plot, and leaves the lab check alone until its page is opened', async () => {
      const fetchMock = backend()
      const user = await open()
      await screen.findByRole('img', { name: /Influent TOC/ })
      expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(['Pick what to plot', 'Trends'])
      expect(requestBodies(fetchMock, 'POST /api/lab/check')).toHaveLength(0)
      await user.click(screen.getByRole('button', { name: 'go to lab' }))
      expect(await page('lab').findByRole('region', { name: 'Samples: Influent TOC (lab)' })).toBeInTheDocument()
    })

    it('picks by parameter and by place, in any order, and leaves out empty places, valves and hidden streams', async () => {
      backend()
      const user = await open()
      await user.click(await screen.findByRole('button', { name: 'Clear' }))
      expect(screen.queryByRole('button', { name: 'Empty place' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Valves' })).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'BAF' })) // the place: its flows and its lab results
      expect(charts()).toEqual(['BAF TOC (lab)', 'BAF 1 flow', 'BAF 2 flow'])
      await user.click(screen.getByRole('button', { name: 'TOC, Influent' })) // then a cell
      expect(charts()).toEqual(['Influent TOC', 'BAF TOC (lab)', 'BAF 1 flow', 'BAF 2 flow'])
      await user.click(screen.getByRole('button', { name: 'Flow' })) // the parameter lets go of all its streams
      expect(charts()).toEqual(['Influent TOC', 'BAF TOC (lab)'])
      await user.click(screen.getByRole('checkbox', { name: 'Valves and pumps' }))
      expect(screen.getByRole('button', { name: 'Valves' })).toBeInTheDocument()
    })

    it('opens a ready-made view over its own stretch of time', async () => {
      const fetchMock = backend()
      const user = await open()
      await user.click(await screen.findByRole('button', { name: 'The bad day' }))
      expect(charts()).toEqual(['BAF 1 flow', 'BAF 2 flow'])
      expect(await screen.findByRole('img', { name: /BAF 1 flow/ })).toBeInTheDocument()
      expect(requestBodies(fetchMock, 'POST /api/streams/series').at(-1)).toMatchObject({ start: '2026-09-03T00:00:00.000Z', end: '2026-09-04T00:00:00.000Z' })
    })

    it('says in a few words what a mark over the charts was, and zooms to it', async () => {
      backend()
      const user = await open()
      await user.click(await screen.findByRole('button', { name: /^Running on battery, 2026-09-01 10:00, 30 min/ }))
      const peek = screen.getByRole('region', { name: 'About: Running on battery' })
      expect(peek).toHaveTextContent('Running on battery 2026-09-01 10:00, for 30 min. Power: BATTERY')
      expect(peek).toHaveTextContent('2026-09-01 12:00 power was out this morning')
      await user.click(within(peek).getByRole('button', { name: 'Zoom to it' }))
      expect(page('trends').getByLabelText('From')).toHaveValue('2026-09-01T09:00')
      await user.click(screen.getByRole('button', { name: /^Note, 2026-09-01 12:00/ }))
      expect(screen.getByRole('region', { name: 'Operator note' })).toHaveTextContent('power was out this morning')
    })

    it('links to the CSV file of what is plotted', async () => {
      backend()
      const user = await open()
      const link = await screen.findByRole('link', { name: 'Export CSV' })
      expect(link).toHaveAttribute('href', expect.stringContaining('point=INF-TOC&point=lab-toc'))
      await user.selectOptions(screen.getByRole('combobox', { name: 'Rows of the CSV file' }), 'hourly means')
      expect(link).toHaveAttribute('href', expect.stringContaining('every=3600'))
    })
  })

  describe('Alarms', () => {
    it('lists what happened beside everything about the first one: why it matters, the signals, the notes', async () => {
      backend()
      await open('alarms')
      const details = await screen.findByRole('region', { name: 'About: Running on battery' })
      expect(details).toHaveTextContent('Mains power was lost.')
      expect(await within(details).findByRole('row', { name: 'Power AC BATTERY AC' })).toBeInTheDocument()
      expect(details).toHaveTextContent('2026-09-01 12:00 power was out this morning')
      expect(page('alarms').getByRole('row', { name: '2026-09-01 10:00 Running on battery 30 min' })).toHaveAttribute('aria-selected', 'true')
    })

    it('narrows the list to a kind of event', async () => {
      backend({ ...EVENTS, events: [OUTAGE, FLOOD] })
      const user = await open('alarms')
      await user.click(await page('alarms').findByRole('button', { name: 'Flood 1' }))
      expect(page('alarms').queryByRole('row', { name: /Running on battery/ })).not.toBeInTheDocument()
      expect(await screen.findByRole('region', { name: 'About: Flood' })).toBeInTheDocument()
    })

    it('shows an event on the plot, zoomed in, and keeps its own range for the way back', async () => {
      const fetchMock = backend()
      const user = await open('alarms')
      await user.click(await page('alarms').findByRole('button', { name: 'Show on the plot' }))
      expect(page('trends').getByLabelText('From')).toHaveValue('2026-09-01T09:00')
      expect(page('trends').getByLabelText('To')).toHaveValue('2026-09-01T11:30')
      await user.click(screen.getByRole('button', { name: 'go to alarms' }))
      expect(page('alarms').getByLabelText('From')).toHaveValue('2026-09-01T00:00')
      expect(page('alarms').getByRole('row', { name: /Running on battery/ })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'go to trends' }))
      await user.click(screen.getByRole('button', { name: 'Undo zoom' }))
      expect(page('trends').getByLabelText('From')).toHaveValue('2026-09-01T00:00')
      expect(requestBodies(fetchMock, 'POST /api/events').length).toBeGreaterThan(0)
    })

    it('opens on the event whose details were asked for over the plot', async () => {
      backend({ ...EVENTS, events: [OUTAGE, FLOOD] })
      const user = await open()
      await user.click(await screen.findByRole('button', { name: /^Flood, / }))
      await user.click(within(screen.getByRole('region', { name: 'About: Flood' })).getByRole('button', { name: 'Details' }))
      expect(page('alarms').getByRole('region', { name: 'About: Flood' })).toBeInTheDocument()
    })

    it('says when nothing happened', async () => {
      backend({ events: [], notes: [] })
      await open('alarms')
      expect(await screen.findByText('Nothing happened in this range.')).toBeInTheDocument()
    })
  })

  describe('Lab check', () => {
    it('sums up each sensor, and lists the samples of the first', async () => {
      backend()
      await open('lab')
      expect(await page('lab').findByRole('row', { name: /Influent TOC \(lab\) 3 -11.5 % 1 of 2 1× sensor not measuring/ })).toHaveAttribute('aria-selected', 'true')
      expect(page('lab').getByRole('row', { name: '2026-09-01 08:00 10 8 -20.0 % ▲ off Influent TOC' })).toBeInTheDocument()
    })

    it('plots a sensor with its lab results', async () => {
      backend()
      const user = await open('lab')
      await user.click(await page('lab').findByRole('button', { name: 'Show on the plot' }))
      expect(charts()).toEqual(['Influent TOC'])
    })
  })

  it('reads the filter runs of the same range once their page is opened, and none without filters in the profile', async () => {
    const runs = { 'POST /api/filters/runs': { body: { flow_unit: null, volume_unit: null, area: null, area_unit: '', clogged_percent: 10, units: [] } } }
    const fetchMock = mockFetch({ 'GET /api/streams?readings=false': { body: { source: 'live', streams: [] } }, ...runs })
    const { rerender } = render(<PlantPages site={{ ...SITE, filters: 'BAF runs' }} view="runs" onView={() => {}} />)
    expect(await screen.findByText('No filter was in use in this range.')).toBeInTheDocument()
    expect(requestBodies(fetchMock, 'POST /api/filters/runs')).toEqual([{ start: '2026-09-01T00:00:00.000Z', end: '2026-09-02T00:00:00.000Z' }])
    rerender(<PlantPages key="other" site={SITE} view="runs" onView={() => {}} />)
    expect(requestBodies(fetchMock, 'POST /api/filters/runs')).toHaveLength(1)
  })

  it('looks at the same range on every page', async () => {
    const fetchMock = backend()
    const user = await open('alarms')
    await user.click(page('alarms').getByRole('button', { name: 'Later' }))
    expect(page('alarms').getByLabelText('From')).toHaveValue('2026-09-02T00:00')
    await user.click(screen.getByRole('button', { name: 'go to lab' }))
    expect(page('lab').getByLabelText('From')).toHaveValue('2026-09-02T00:00')
    await user.click(screen.getByRole('button', { name: 'go to trends' }))
    expect(page('trends').getByLabelText('From')).toHaveValue('2026-09-02T00:00')
    await screen.findByRole('img', { name: /Influent TOC/ })
    await user.click(page('trends').getByRole('button', { name: 'Later' })) // and from the plot to the others
    await user.click(screen.getByRole('button', { name: 'go to lab' }))
    expect(await page('lab').findByDisplayValue('2026-09-03T00:00')).toBeInTheDocument()
    expect(requestBodies(fetchMock, 'POST /api/lab/check')[0]).toEqual({ start: '2026-09-02T00:00:00.000Z', end: '2026-09-03T00:00:00.000Z' })
  })
})
