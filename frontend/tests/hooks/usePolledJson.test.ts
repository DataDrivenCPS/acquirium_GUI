import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockFetch } from '../support/mockFetch'
import { setRefreshSeconds, usePolledJson, useRefreshMs } from '../../src/hooks/usePolledJson'

// advanceTimersByTimeAsync moves the fake clock forward and lets pending fetches finish;
// act() tells React to apply the resulting state updates before we look
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

describe('usePolledJson', () => {
  beforeEach(() => {
    vi.useFakeTimers() // the hook re-polls every 3 s; a fake clock lets tests skip ahead instantly
  })
  afterEach(() => {
    setRefreshSeconds(3) // the refresh rate is kept outside React, so a test that changes it puts it back
  })

  it('reports checking, then the data once the backend answers', async () => {
    mockFetch({ 'GET /api/x': { body: { n: 1 } } })
    const { result } = renderHook(() => usePolledJson<{ n: number }>('/api/x'))
    expect(result.current).toEqual({ state: 'checking' })
    await advance(0)
    expect(result.current).toEqual({ state: 'ok', data: { n: 1 } })
  })

  it('reports starting while checks fail before any has succeeded, however often they fail', async () => {
    mockFetch({ 'GET /api/err': { status: 500, body: {} } })
    const failing = renderHook(() => usePolledJson('/api/down')) // no route: network failure
    const erroring = renderHook(() => usePolledJson('/api/err'))
    await advance(0)
    expect(failing.result.current).toEqual({ state: 'starting' })
    expect(erroring.result.current).toEqual({ state: 'starting' })
    await advance(3000)
    expect(failing.result.current).toEqual({ state: 'starting' })
  })

  it('reports the data once a starting backend comes up', async () => {
    let up = false
    mockFetch({ 'GET /api/x': () => (up ? { body: { n: 1 } } : { status: 500, body: {} }) })
    const { result } = renderHook(() => usePolledJson<{ n: number }>('/api/x'))
    await advance(0)
    expect(result.current).toEqual({ state: 'starting' })
    up = true
    await advance(3000)
    expect(result.current).toEqual({ state: 'ok', data: { n: 1 } })
  })

  it('reports unreachable when a check fails after an earlier one succeeded, and keeps saying so', async () => {
    let up = true
    mockFetch({ 'GET /api/x': () => (up ? { body: {} } : { status: 500, body: {} }) })
    const { result } = renderHook(() => usePolledJson('/api/x'))
    await advance(0)
    up = false
    await advance(3000)
    expect(result.current).toEqual({ state: 'unreachable' })
    await advance(3000)
    expect(result.current).toEqual({ state: 'unreachable' }) // not back to starting: it was up before
  })

  it('polls again every 3 seconds and picks up changes', async () => {
    let n = 1
    const fetchMock = mockFetch({ 'GET /api/x': () => ({ body: { n: n++ } }) })
    const { result } = renderHook(() => usePolledJson<{ n: number }>('/api/x'))
    await advance(0)
    await advance(3000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.current).toEqual({ state: 'ok', data: { n: 2 } })
  })

  it('waits for the refresh rate between an answer and the next check', async () => {
    setRefreshSeconds(10)
    const fetchMock = mockFetch({ 'GET /api/x': { body: {} } })
    renderHook(() => usePolledJson('/api/x'))
    await advance(0)
    await advance(9000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await advance(1000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps checking every 3 seconds until the backend answers, however long the refresh rate', async () => {
    setRefreshSeconds(600)
    let up = false
    mockFetch({ 'GET /api/x': () => (up ? { body: { n: 1 } } : { status: 500, body: {} }) })
    const { result } = renderHook(() => usePolledJson<{ n: number }>('/api/x'))
    await advance(0)
    expect(result.current).toEqual({ state: 'starting' })
    up = true
    await advance(3000)
    expect(result.current).toEqual({ state: 'ok', data: { n: 1 } })
  })

  it('checks every 3 seconds again once the backend stops answering, so the page notices it coming back', async () => {
    setRefreshSeconds(600)
    let up = true
    mockFetch({ 'GET /api/x': () => (up ? { body: {} } : { status: 500, body: {} }) })
    const { result } = renderHook(() => usePolledJson('/api/x'))
    await advance(0)
    up = false
    await advance(600_000)
    expect(result.current).toEqual({ state: 'unreachable' })
    up = true
    await advance(3000)
    expect(result.current).toEqual({ state: 'ok', data: {} })
  })

  it('applies a new refresh rate to a poll that is already waiting', async () => {
    const fetchMock = mockFetch({ 'GET /api/x': { body: {} } })
    renderHook(() => usePolledJson('/api/x'))
    await advance(0)
    setRefreshSeconds(60) // longer: the check that was 3 s away is put off
    await advance(59_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    setRefreshSeconds(2) // shorter: the next check is 2 s from now, not at the end of the old minute
    await advance(2000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await advance(2000)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('does not ask again while a check is still unanswered', async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => {})) // a backend that never answers
    vi.stubGlobal('fetch', fetchMock)
    renderHook(() => usePolledJson('/api/x'))
    await advance(30_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('stops polling when the component goes away', async () => {
    const fetchMock = mockFetch({ 'GET /api/x': { body: {} } })
    const { unmount } = renderHook(() => usePolledJson('/api/x'))
    await advance(0)
    unmount()
    await advance(10000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('asks once for two components that poll the same url, and tells both', async () => {
    const fetchMock = mockFetch({ 'GET /api/x': { body: { n: 1 } } })
    const first = renderHook(() => usePolledJson<{ n: number }>('/api/x'))
    const second = renderHook(() => usePolledJson<{ n: number }>('/api/x'))
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(first.result.current).toEqual({ state: 'ok', data: { n: 1 } })
    expect(second.result.current).toEqual({ state: 'ok', data: { n: 1 } })
    await advance(3000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('gives a component that starts later the answer that is already there', async () => {
    const fetchMock = mockFetch({ 'GET /api/x': { body: { n: 1 } } })
    renderHook(() => usePolledJson('/api/x'))
    await advance(0)
    const later = renderHook(() => usePolledJson<{ n: number }>('/api/x'))
    expect(later.result.current).toEqual({ state: 'ok', data: { n: 1 } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps polling while one of the components is left, and stops with the last', async () => {
    const fetchMock = mockFetch({ 'GET /api/x': { body: {} } })
    const first = renderHook(() => usePolledJson('/api/x'))
    const second = renderHook(() => usePolledJson('/api/x'))
    await advance(0)
    first.unmount()
    await advance(3000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    second.unmount()
    await advance(10000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  // a hook's arguments can change between renders: rerender() renders the same hook again with new ones
  const withUrl = (url: string | null) => renderHook((props: { url: string | null }) => usePolledJson<{ n: number }>(props.url), { initialProps: { url } })

  it('asks nothing while it has no url, and starts when it gets one', async () => {
    const fetchMock = mockFetch({ 'GET /api/x': { body: { n: 1 } } })
    const { result, rerender } = withUrl(null)
    await advance(10000)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current).toEqual({ state: 'checking' })
    rerender({ url: '/api/x' })
    await advance(0)
    expect(result.current).toEqual({ state: 'ok', data: { n: 1 } })
  })

  it('stops polling when its url is taken away', async () => {
    const fetchMock = mockFetch({ 'GET /api/x': { body: { n: 1 } } })
    const { result, rerender } = withUrl('/api/x')
    await advance(0)
    rerender({ url: null })
    await advance(10000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current).toEqual({ state: 'checking' })
  })
})

describe('useRefreshMs', () => {
  afterEach(() => {
    setRefreshSeconds(3)
  })

  it('is the refresh rate in milliseconds, and follows it when it is set', () => {
    const { result } = renderHook(() => useRefreshMs())
    expect(result.current).toBe(3000)
    act(() => setRefreshSeconds(60))
    expect(result.current).toBe(60_000)
  })
})
