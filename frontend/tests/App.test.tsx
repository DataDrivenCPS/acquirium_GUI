import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { clockName, setClock } from '../src/clock'
import { CPU, PUMP_STATE } from './support/fixtures'
import { mockFetch, requestBodies } from './support/mockFetch'
import { EVENTS, INF_TOC, OUTAGE, PLANT, SITE } from './support/site'

describe('App', () => {
  beforeEach(() => localStorage.clear()) // the dashboards are kept in the browser (see dashboards.ts)

  it('lists the windows in screen order: streams and graph, the query tools, then drivers', () => {
    mockFetch({}) // no backend: the windows just say they're waiting for it to start
    render(<App />)
    // the page's order also decides the Tab key order, so it must match where App.css places the windows
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual([
      'Streams',
      'Graph',
      'Query builder',
      'Python',
      'Query results',
      'Drivers',
    ])
    expect(screen.getByRole('complementary', { name: 'System status' })).toBeInTheDocument()
  })

  it('shows the streams clicked in the Streams window in the Query results window', async () => {
    const meta = { source: 'live', columns: ['point', 'point.label'], rows: [[CPU.point, 'CPU usage'], [PUMP_STATE.point, 'Pump state']], total_rows: 2, truncated: false }
    const fetchMock = mockFetch({
      'GET /api/streams': { body: { source: 'live', streams: [CPU, PUMP_STATE] } },
      'POST /api/query/streams': { body: meta },
    })
    render(<App />)
    const streams = screen.getByRole('region', { name: 'Streams' })
    const user = userEvent.setup()
    await user.click((await within(streams).findByRole('cell', { name: 'CPU usage' })).closest('tr')!)
    await user.keyboard('{Control>}')
    await user.click(within(streams).getByRole('cell', { name: 'Pump state' }).closest('tr')!)

    const results = screen.getByRole('region', { name: 'Query results' })
    expect(await within(results).findByText('2 streams selected')).toBeInTheDocument()
    expect(requestBodies(fetchMock, 'POST /api/query/streams').at(-1)).toEqual({ points: [CPU.point, PUMP_STATE.point] })
    expect(within(streams).getAllByRole('row', { selected: true })).toHaveLength(2)
  })

  it('keeps the plots added on the Streams page on the dashboards of the Dashboard page, also when the app is opened again', async () => {
    const series = ({ points }: { points: string[] }) => ({
      start: '2026-12-14T16:00:00+00:00',
      end: '2026-12-15T16:03:14+00:00',
      every_seconds: 300,
      aggregate: 'mean',
      series: points.map((point) => ({ point, times: ['2026-12-15T16:00:00+00:00'], values: [15.5], states: null })),
    })
    const backend = () =>
      mockFetch({
        'GET /api/streams': { body: { source: 'live', streams: [CPU, PUMP_STATE] } },
        'POST /api/streams/series': (body) => ({ body: series(body as { points: string[] }) }),
      })
    const streamsPage = () => within(screen.getByRole('tabpanel', { name: 'Streams' }))
    const dashboard = () => within(screen.getByRole('tabpanel', { name: 'Dashboard' }))
    const namePlot = () => streamsPage().getByRole('textbox', { name: 'Name for this plot' })
    backend()
    const first = render(<App />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Streams' }))
    await user.click((await streamsPage().findByRole('cell', { name: 'CPU usage' })).closest('tr')!)
    await user.type(namePlot(), 'Load{Enter}')

    await user.click(screen.getByRole('tab', { name: 'Dashboard' }))
    expect(within(await dashboard().findByRole('region', { name: 'Load' })).getByRole('figure', { name: 'CPU usage' })).toBeInTheDocument()

    // a second dashboard is open as soon as it is made, and is then the one the Streams page adds to
    await user.type(dashboard().getByRole('textbox', { name: 'Name for a new dashboard' }), 'Lab{Enter}')
    expect(dashboard().getByRole('button', { name: 'Lab 0', pressed: true })).toBeInTheDocument()
    expect(dashboard().queryByRole('region', { name: 'Load' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Streams' }))
    expect(streamsPage().getByRole('combobox', { name: 'Dashboard to add to' })).toHaveValue('Lab')
    await user.type(namePlot(), 'Load again{Enter}')
    await user.click(screen.getByRole('tab', { name: 'Dashboard' }))
    expect(await dashboard().findByRole('region', { name: 'Load again' })).toBeInTheDocument()

    first.unmount() // the app is closed, and opened again: on its first dashboard
    backend()
    render(<App />)
    await user.click(screen.getByRole('tab', { name: 'Dashboard' }))
    const again = within(await dashboard().findByRole('region', { name: 'Load' }))
    await user.click(again.getByRole('button', { name: 'Remove Load from the dashboard' }))
    expect(dashboard().queryByRole('region', { name: 'Load' })).not.toBeInTheDocument()
    expect(dashboard().getByText(/Nothing on this dashboard yet/)).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('acquirium-gui:dashboard')!)).toEqual([
      { name: 'Dashboard', panels: [], gauges: [] },
      { name: 'Lab', panels: [{ name: 'Load again', points: [CPU.point], choice: { range: 'day' } }], gauges: [] },
    ])
  })

  it('opens another dashboard when the open one is deleted', async () => {
    localStorage.setItem('acquirium-gui:dashboard', JSON.stringify([{ name: 'Plant', panels: [] }, { name: 'Lab', panels: [] }]))
    mockFetch({})
    render(<App />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Dashboard' }))
    const dashboard = within(screen.getByRole('tabpanel', { name: 'Dashboard' }))
    await user.click(dashboard.getByRole('button', { name: 'Lab 0' }))
    await user.click(dashboard.getByRole('button', { name: 'Delete the dashboard Lab' }))
    expect(dashboard.getByRole('button', { name: 'Plant 0', pressed: true })).toBeInTheDocument()
    await user.click(dashboard.getByRole('button', { name: 'Delete the dashboard Plant' }))
    expect(dashboard.getByRole('button', { name: 'Dashboard 0', pressed: true })).toBeInTheDocument() // there is always one
  })

  it('keeps the gauges added on the Streams page on the open dashboard, with the limits set for them there', async () => {
    mockFetch({ 'GET /api/streams': { body: { source: 'live', streams: [CPU, PUMP_STATE] } } })
    render(<App />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Streams' }))
    const streamsPage = within(screen.getByRole('tabpanel', { name: 'Streams' }))
    await user.click((await streamsPage.findByRole('cell', { name: 'CPU usage' })).closest('tr')!)
    await user.click(streamsPage.getByRole('button', { name: 'Add as gauge' }))

    await user.click(screen.getByRole('tab', { name: 'Dashboard' }))
    const dashboard = within(screen.getByRole('tabpanel', { name: 'Dashboard' }))
    expect(dashboard.getByRole('button', { name: 'Dashboard 1', pressed: true })).toBeInTheDocument()
    expect(await dashboard.findByRole('meter', { name: 'CPU usage' })).toHaveAttribute('aria-valuenow', '15.5')
    await user.click(dashboard.getByRole('button', { name: 'Limits of CPU usage' }))
    await user.type(dashboard.getByRole('spinbutton', { name: 'Low limit of CPU usage' }), '0')
    await user.type(dashboard.getByRole('spinbutton', { name: 'High limit of CPU usage' }), '100{Enter}')
    expect(dashboard.getByRole('meter', { name: 'CPU usage' })).toHaveAttribute('aria-valuemax', '100')
    expect(JSON.parse(localStorage.getItem('acquirium-gui:dashboard')!)).toEqual([{ name: 'Dashboard', panels: [], gauges: [{ point: CPU.point, low: 0, high: 100 }] }])

    await user.click(dashboard.getByRole('button', { name: 'Remove the gauge of CPU usage' }))
    expect(dashboard.getByText(/Nothing on this dashboard yet/)).toBeInTheDocument()
  })

  it('reads nothing for the plots of the dashboards while another page is shown', async () => {
    localStorage.setItem('acquirium-gui:dashboard', JSON.stringify([{ name: 'Plant', panels: [{ name: 'Load', points: [CPU.point], choice: { range: 'day' } }] }]))
    const fetchMock = mockFetch({ 'GET /api/streams': { body: { source: 'live', streams: [CPU, PUMP_STATE] } } })
    render(<App />)
    await within(screen.getByRole('region', { name: 'Streams' })).findByRole('cell', { name: 'CPU usage' })
    await new Promise((done) => setTimeout(done, 400)) // longer than the wait before a request is sent
    expect(requestBodies(fetchMock, 'POST /api/streams/series')).toEqual([])
  })

  const streamsRequests = (fetchMock: ReturnType<typeof mockFetch>) => fetchMock.mock.calls.filter(([url]) => url === '/api/streams')

  it('asks for the streams once, for the Streams window and the Streams page together', async () => {
    const fetchMock = mockFetch({ 'GET /api/streams': { body: { source: 'live', streams: [CPU, PUMP_STATE] } } })
    render(<App />)
    await within(screen.getByRole('region', { name: 'Streams' })).findByRole('cell', { name: 'CPU usage' })
    expect(streamsRequests(fetchMock)).toHaveLength(1)
    await userEvent.click(screen.getByRole('tab', { name: 'Streams' }))
    // the page already has the list: it shares the window's poll instead of asking again
    expect(within(screen.getByRole('tabpanel', { name: 'Streams' })).getByRole('cell', { name: 'CPU usage' })).toBeInTheDocument()
    expect(streamsRequests(fetchMock)).toHaveLength(1)
  })

  it("keeps the Streams page's picks apart from the Streams window's, so they ask nothing of the query results", async () => {
    const fetchMock = mockFetch({ 'GET /api/streams': { body: { source: 'live', streams: [CPU, PUMP_STATE] } } })
    render(<App />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Streams' }))
    const page = screen.getByRole('tabpanel', { name: 'Streams' })
    await user.click((await within(page).findByRole('cell', { name: 'CPU usage' })).closest('tr')!)
    expect(within(page).getAllByRole('row', { selected: true })).toHaveLength(1)
    expect(requestBodies(fetchMock, 'POST /api/query/streams')).toEqual([])
    await user.click(screen.getByRole('tab', { name: 'Acquirium GUI' }))
    expect(within(screen.getByRole('region', { name: 'Streams' })).queryAllByRole('row', { selected: true })).toHaveLength(0)
  })

  it('opens on the Plant trends page, on the clock of the plant, when the backend has a site profile', async () => {
    mockFetch({ 'GET /api/site': { body: SITE }, 'GET /api/streams?readings=false': { body: { source: 'live', streams: PLANT } } })
    render(<App />)
    expect(await screen.findByRole('tab', { name: 'Plant trends', selected: true })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Plant trends' })).toBeInTheDocument()
    expect(screen.getByText('Test plant')).toBeInTheDocument()
    expect(clockName()).toBe('SCADA clock')
    // the pages that only a site profile can fill have a tab now
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Acquirium GUI', 'Plant trends', 'Alarms', 'Lab check', 'Streams', 'Dashboard', 'Documentation'])
    setClock(null, '') // back to this computer's clock, for the other tests
  })

  it('opens on the overview of the plant where the profile has one, and goes from there to the alarms and the plot', async () => {
    const at = '2026-09-01T12:00:00+00:00'
    const plant = {
      at, days: 7, days_old: 0, events: [{ ...OUTAGE, on: true }],
      parts: [{ label: 'Influent', states: [], values: [{ point: INF_TOC.point, label: 'Influent TOC', unit: 'ppm', value: 8, time: at, late: false, still: false, curve: [] }] }],
    }
    const fetchMock = mockFetch({
      'GET /api/site': { body: { ...SITE, overview: true } }, 'GET /api/streams?readings=false': { body: { source: 'live', streams: PLANT } },
      'POST /api/overview': { body: plant }, 'POST /api/events': { body: EVENTS }, 'POST /api/events/context': { body: { signals: [] } },
    })
    render(<App />)
    const user = userEvent.setup()
    expect(await screen.findByRole('tab', { name: 'Plant overview', selected: true })).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /Running on battery for/ }))
    expect(screen.getByRole('tab', { name: 'Alarms', selected: true })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'About: Running on battery' })).toBeInTheDocument()
    await vi.waitFor(() => expect(requestBodies(fetchMock, 'POST /api/events')).toContainEqual({ start: '2026-08-25T12:00:00.000Z', end: '2026-09-01T12:01:00.000Z' }))

    await user.click(screen.getByRole('tab', { name: 'Plant overview' }))
    await user.click(screen.getByRole('button', { name: 'Influent TOC' }))
    expect(screen.getByRole('tab', { name: 'Plant trends', selected: true })).toBeInTheDocument()
    await vi.waitFor(() => expect(requestBodies(fetchMock, 'POST /api/streams/series')).toContainEqual(expect.objectContaining({ points: [INF_TOC.point], start: '2026-08-29T12:00:00.000Z' })))
    setClock(null, '')
  })
})
