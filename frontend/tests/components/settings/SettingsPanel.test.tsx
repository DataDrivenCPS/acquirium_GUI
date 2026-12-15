import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import SettingsPanel from '../../../src/components/settings/SettingsPanel'
import { setRefreshSeconds, usePolledJson } from '../../../src/hooks/usePolledJson'
import { mockFetch, requestBodies } from '../../support/mockFetch'

// What GET /api/settings answers: the values in force, the defaults to reset to, and each value's range
const DEFAULTS = { resolution: { min_score: 0.4, margin: 0.1, candidate_count: 5 }, results: { max_rows: 1000 }, refresh: { seconds: 60 } }
const LIMITS = {
  resolution: { min_score: { min: 0, max: 1 }, margin: { min: 0, max: 1 }, candidate_count: { min: 2, max: 20 } },
  results: { max_rows: { min: 1, max: 100000 } },
  refresh: { seconds: { min: 1, max: 3600 } },
}
const payload = (values = DEFAULTS) => ({ values, defaults: DEFAULTS, limits: LIMITS })

const SAVED_ROWS = { ...DEFAULTS, results: { max_rows: 50 } }

// The settings button; its accessible name starts with "Settings"
const settingsButton = () => screen.getByRole('button', { name: /^Settings/ })
const openPanel = async () => userEvent.click(settingsButton())
// Waits until the saved values are in the form, so edits are made on real data
const loaded = () => screen.findByDisplayValue('1000')

describe('SettingsPanel', () => {
  it('starts as a closed button and drops the window down when clicked, then closes again', async () => {
    mockFetch({ 'GET /api/settings': { body: payload() } })
    render(<SettingsPanel />)
    await loaded()
    expect(settingsButton()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('Maximum Rows')).not.toBeVisible()

    await openPanel()
    expect(settingsButton()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Maximum Rows')).toBeVisible()

    await userEvent.click(settingsButton())
    expect(screen.getByText('Maximum Rows')).not.toBeVisible()
  })

  it('closes on Escape and puts the focus back on the button', async () => {
    mockFetch({ 'GET /api/settings': { body: payload() } })
    render(<SettingsPanel />)
    await loaded()
    await openPanel()
    await userEvent.keyboard('{Escape}')
    expect(screen.getByText('Maximum Rows')).not.toBeVisible()
    expect(settingsButton()).toHaveFocus()
  })

  it('closes on a click elsewhere on the page, but stays open for clicks inside', async () => {
    mockFetch({ 'GET /api/settings': { body: payload() } })
    render(
      <>
        <p>Somewhere else</p>
        <SettingsPanel />
      </>,
    )
    await loaded()
    await openPanel()
    await userEvent.click(screen.getByText('Maximum Rows'))
    expect(screen.getByText('Maximum Rows')).toBeVisible()
    await userEvent.click(screen.getByText('Somewhere else'))
    expect(screen.getByText('Maximum Rows')).not.toBeVisible()
  })

  it('opens with the Query results and Live data groups expanded, and each group bar toggles its settings', async () => {
    mockFetch({ 'GET /api/settings': { body: payload() } })
    render(<SettingsPanel />)
    await loaded()
    await openPanel()
    const resolution = screen.getByRole('button', { name: /Text resolution/ })
    const results = screen.getByRole('button', { name: /Query results/ })
    expect(results).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /Live data/ })).toHaveAttribute('aria-expanded', 'true')
    expect(resolution).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('Candidates Shown')).not.toBeVisible()

    await userEvent.click(resolution)
    expect(screen.getByText('Candidates Shown')).toBeVisible()
    await userEvent.click(results)
    expect(screen.getByText('Maximum Rows')).not.toBeVisible()
  })

  it('shows the saved values and the description of each setting', async () => {
    mockFetch({ 'GET /api/settings': { body: payload({ ...DEFAULTS, results: { max_rows: 250 } }) } })
    render(<SettingsPanel />)
    await openPanel()
    expect(await screen.findByLabelText('Maximum Rows')).toHaveValue(250)
    expect(screen.getByText('The maximum amount of rows for every query result.')).toBeInTheDocument()
    expect(screen.getByText('If multiple candidate scores are within this margin, the candidate pick list is triggered.')).toBeInTheDocument()
  })

  it('has the refresh rate, in seconds, under Live data', async () => {
    mockFetch({ 'GET /api/settings': { body: payload({ ...DEFAULTS, refresh: { seconds: 30 } }) } })
    render(<SettingsPanel />)
    await openPanel()
    expect(await screen.findByLabelText('Refresh Rate (seconds)')).toHaveValue(30)
    expect(screen.getByText('range 1 to 3600')).toBeInTheDocument()
    expect(screen.getByText('The seconds between two updates of the streams, the drivers and the status.')).toBeInTheDocument()
  })

  it('leaves out a group the backend does not send, as one started before the setting existed does not', async () => {
    const { refresh: _, ...before } = DEFAULTS
    mockFetch({ 'GET /api/settings': { body: { values: before, defaults: before, limits: LIMITS } } })
    render(<SettingsPanel />)
    await loaded()
    await openPanel()
    expect(screen.getByText('Maximum Rows')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Live data/ })).not.toBeInTheDocument()
  })

  it('saves an edit to the backend with every setting, and then says Saved', async () => {
    const fetchMock = mockFetch({
      'GET /api/settings': { body: payload() },
      'PUT /api/settings': { body: payload(SAVED_ROWS) },
    })
    render(<SettingsPanel />)
    await openPanel()
    const maxRows = await screen.findByLabelText('Maximum Rows')
    await userEvent.clear(maxRows)
    await userEvent.type(maxRows, '50')

    await waitFor(() => expect(requestBodies(fetchMock, 'PUT /api/settings')).toEqual([SAVED_ROWS])) // one request, not one per key
    expect(await screen.findByText('Saved')).toBeInTheDocument()
  })

  it('shows an error and sends nothing for a value outside its range', async () => {
    const fetchMock = mockFetch({ 'GET /api/settings': { body: payload() } })
    render(<SettingsPanel />)
    await openPanel()
    const maxRows = await screen.findByLabelText('Maximum Rows')
    await userEvent.clear(maxRows)
    await userEvent.type(maxRows, '0')

    expect(await screen.findByText('Enter a whole number from 1 to 100000.')).toBeInTheDocument()
    expect(maxRows).toHaveAttribute('aria-invalid', 'true')
    await new Promise((resolve) => setTimeout(resolve, 500)) // longer than the save delay
    expect(requestBodies(fetchMock, 'PUT /api/settings')).toEqual([])
  })

  it('does not say Saved while an entry is invalid, and says Saved again once it is fixed', async () => {
    mockFetch({
      'GET /api/settings': { body: payload() },
      'PUT /api/settings': { body: payload(SAVED_ROWS) },
    })
    render(<SettingsPanel />)
    await openPanel()
    const maxRows = await screen.findByLabelText('Maximum Rows')
    expect(await screen.findByText('Saved')).toBeInTheDocument()

    await userEvent.clear(maxRows)
    await userEvent.type(maxRows, '0')
    expect(await screen.findByText('Invalid')).toBeInTheDocument()
    expect(screen.queryByText('Saved')).not.toBeInTheDocument()
    expect(settingsButton()).toHaveAccessibleName('Settings: invalid')

    await userEvent.clear(maxRows)
    await userEvent.type(maxRows, '50')
    expect(await screen.findByText('Saved')).toBeInTheDocument()
  })

  it('offers Reset only for a setting that differs from its default, and Reset puts the default back and saves it', async () => {
    const fetchMock = mockFetch({
      'GET /api/settings': { body: payload(SAVED_ROWS) },
      'PUT /api/settings': { body: payload() },
    })
    render(<SettingsPanel />)
    await openPanel()
    await screen.findByDisplayValue('50')
    expect(screen.getAllByRole('button', { name: /^Reset (?!all)/ })).toHaveLength(1) // only Maximum Rows differs

    await userEvent.click(screen.getByRole('button', { name: 'Reset Maximum Rows' }))
    expect(screen.getByLabelText('Maximum Rows')).toHaveValue(1000)
    await waitFor(() => expect(requestBodies(fetchMock, 'PUT /api/settings')).toEqual([DEFAULTS]))
    expect(screen.queryByRole('button', { name: 'Reset Maximum Rows' })).not.toBeInTheDocument()
  })

  it('Reset all to defaults asks the backend to reset and shows the defaults', async () => {
    const fetchMock = mockFetch({
      'GET /api/settings': { body: payload(SAVED_ROWS) },
      'POST /api/settings/reset': { body: payload() },
    })
    render(<SettingsPanel />)
    await openPanel()
    await screen.findByDisplayValue('50')

    await userEvent.click(screen.getByRole('button', { name: 'Reset all to defaults' }))
    await loaded()
    expect(requestBodies(fetchMock, 'POST /api/settings/reset')).toHaveLength(1)
  })

  it('Reset all to defaults clears an invalid entry even when the saved value is already the default', async () => {
    mockFetch({
      'GET /api/settings': { body: payload() },
      'POST /api/settings/reset': { body: payload() },
    })
    render(<SettingsPanel />)
    await openPanel()
    const maxRows = await screen.findByLabelText('Maximum Rows')
    await userEvent.clear(maxRows)
    await userEvent.type(maxRows, '0')
    expect(await screen.findByText('Invalid')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Reset all to defaults' }))
    await waitFor(() => expect(screen.getByLabelText('Maximum Rows')).toHaveValue(1000))
    expect(screen.queryByText('Invalid')).not.toBeInTheDocument()
    expect(await screen.findByText('Saved')).toBeInTheDocument()
  })

  it('offers Reset for an invalid entry, and it puts the default back', async () => {
    mockFetch({ 'GET /api/settings': { body: payload() } })
    render(<SettingsPanel />)
    await openPanel()
    const maxRows = await screen.findByLabelText('Maximum Rows')
    await userEvent.clear(maxRows)
    await userEvent.type(maxRows, '0')

    await userEvent.click(await screen.findByRole('button', { name: 'Reset Maximum Rows' }))
    expect(screen.getByLabelText('Maximum Rows')).toHaveValue(1000)
    expect(screen.queryByText('Invalid')).not.toBeInTheDocument()
  })

  it('saves again once the backend is back, when an edit was made while it was down', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let down = true
    const fetchMock = mockFetch({
      'GET /api/settings': { body: payload() },
      'PUT /api/settings': () => {
        if (down) throw new TypeError('Failed to fetch') // how a request to a stopped backend fails
        return { body: payload(SAVED_ROWS) }
      },
    })
    render(<SettingsPanel />)
    await openPanel()
    const maxRows = await screen.findByLabelText('Maximum Rows')
    await userEvent.clear(maxRows)
    await userEvent.type(maxRows, '50')
    expect(await screen.findByText('Not saved: Backend unreachable')).toBeInTheDocument()

    down = false
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(await screen.findByText('Saved')).toBeInTheDocument()
    expect(requestBodies(fetchMock, 'PUT /api/settings').at(-1)).toEqual(SAVED_ROWS)
  })

  it('keeps a typed score and its slider the same, taking hundredths and nothing finer', async () => {
    mockFetch({ 'GET /api/settings': { body: payload() }, 'PUT /api/settings': { body: payload() } })
    render(<SettingsPanel />)
    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Text resolution' }))
    const score = await screen.findByLabelText('Minimum Candidate Score')
    await userEvent.clear(score)
    await userEvent.type(score, '0.33')
    expect(screen.getByLabelText('Minimum Candidate Score slider')).toHaveValue('0.33') // the slider used to snap to 0.35
    await userEvent.type(score, '3')
    expect(await screen.findByText('Enter a value from 0 to 1 in steps of 0.01.')).toBeInTheDocument()
  })

  it('says so when a save fails', async () => {
    mockFetch({
      'GET /api/settings': { body: payload() },
      'PUT /api/settings': { status: 422, body: { detail: 'results max_rows: too big' } },
    })
    render(<SettingsPanel />)
    await openPanel()
    const maxRows = await screen.findByLabelText('Maximum Rows')
    await userEvent.type(maxRows, '5')
    expect(await screen.findByText(/Not saved: results max_rows: too big/)).toBeInTheDocument()
  })
})

// The refresh rate is the one setting the page itself uses: it is how long the polls (usePolledJson) wait
describe('SettingsPanel refresh rate', () => {
  // A stand-in for a window that lists live data
  function Streams() {
    usePolledJson('/api/streams')
    return null
  }
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const asked = (fetchMock: ReturnType<typeof mockFetch>, url: string) => fetchMock.mock.calls.filter(([called]) => called === url).length

  it('makes the polls wait the saved refresh rate, and a new one as soon as it is typed', async () => {
    vi.useFakeTimers()
    const saved = { ...DEFAULTS, refresh: { seconds: 10 } }
    const fetchMock = mockFetch({
      'GET /api/settings': { body: payload(saved) },
      'PUT /api/settings': (body) => ({ body: payload(body as typeof DEFAULTS) }),
      'GET /api/streams': { body: {} },
    })
    try {
      render(
        <>
          <Streams />
          <SettingsPanel />
        </>,
      )
      await advance(0) // the settings and the first streams arrive
      await advance(9000)
      expect(asked(fetchMock, '/api/streams')).toBe(1) // not after 3 s: the saved rate is 10 s
      await advance(1000)
      expect(asked(fetchMock, '/api/streams')).toBe(2)

      fireEvent.change(screen.getByLabelText('Refresh Rate (seconds)'), { target: { value: '2' } })
      await advance(2000)
      expect(asked(fetchMock, '/api/streams')).toBe(3)
      expect(requestBodies(fetchMock, 'PUT /api/settings')).toEqual([{ ...DEFAULTS, refresh: { seconds: 2 } }])
    } finally {
      setRefreshSeconds(3)
    }
  })
})
