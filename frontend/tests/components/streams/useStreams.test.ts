import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Stream } from '../../../src/api/types'
import { useStreams } from '../../../src/components/streams/useStreams'
import { CPU, PUMP_STATE } from '../../support/fixtures'
import { mockFetch } from '../../support/mockFetch'

// moves the fake clock forward and lets pending fetches finish (see usePolledJson.test.ts)
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const unread = (stream: Stream): Stream => ({ ...stream, latest_time: null, latest_value: null })
const FULL = { source: 'live', streams: [CPU, PUMP_STATE] }
const QUICK = { source: 'live', streams: [CPU, PUMP_STATE].map(unread) }
const QUICK_URL = '/api/streams?readings=false'

describe('useStreams', () => {
  beforeEach(() => {
    vi.useFakeTimers() // the polls wait between checks; a fake clock lets tests skip ahead
  })

  // A backend that lists the streams at once but takes `ms` to read their newest values
  const slowBackend = (ms: number) =>
    mockFetch({
      'GET /api/streams': () => new Promise((resolve) => setTimeout(() => resolve({ body: FULL }), ms)),
      [`GET ${QUICK_URL}`]: { body: QUICK },
    })
  const asked = (fetchMock: ReturnType<typeof mockFetch>, url: string) => fetchMock.mock.calls.filter(([asked]) => asked === url).length

  it('gives the list without its values while they are being read, then the list with them', async () => {
    slowBackend(20000)
    const { result } = renderHook(() => useStreams())
    expect(result.current).toEqual({ result: { state: 'checking' }, valuesPending: false })
    await advance(0)
    expect(result.current).toEqual({ result: { state: 'ok', data: QUICK }, valuesPending: true })
    await advance(20000)
    expect(result.current).toEqual({ result: { state: 'ok', data: FULL }, valuesPending: false })
  })

  it('asks for the list without values only until the values are in, and goes on refreshing the full list', async () => {
    const fetchMock = slowBackend(20000)
    renderHook(() => useStreams())
    await advance(20000)
    const untilThen = asked(fetchMock, QUICK_URL)
    await advance(60000)
    expect(asked(fetchMock, QUICK_URL)).toBe(untilThen)
    expect(asked(fetchMock, '/api/streams')).toBeGreaterThan(1)
  })

  it('asks once for the Streams window and the Streams page together', async () => {
    const fetchMock = slowBackend(20000)
    renderHook(() => useStreams())
    renderHook(() => useStreams())
    await advance(0)
    expect([asked(fetchMock, '/api/streams'), asked(fetchMock, QUICK_URL)]).toEqual([1, 1])
  })

  it('says what the full list says while the backend answers neither request', async () => {
    mockFetch({}) // every request fails, like a backend that is still starting
    const { result } = renderHook(() => useStreams())
    await advance(0)
    expect(result.current).toEqual({ result: { state: 'starting' }, valuesPending: false })
  })

  it('shows the full list alone with a backend that does not know the quick one', async () => {
    mockFetch({ 'GET /api/streams': { body: FULL } })
    const { result } = renderHook(() => useStreams())
    await advance(0)
    expect(result.current).toEqual({ result: { state: 'ok', data: FULL }, valuesPending: false })
  })
})
