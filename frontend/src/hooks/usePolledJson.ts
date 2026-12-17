import { useCallback, useSyncExternalStore } from 'react'

// How long to wait before asking again while the backend does not answer, in milliseconds. The backend can take a
// while to start Acquirium, so one check at page load is not enough.
const RETRY_MS = 3000

// How long to wait before asking again once the backend has answered: the Refresh Rate of the Settings window,
// which sets it with setRefreshSeconds. Until the settings arrive it is the same 3 s.
let refreshMs = RETRY_MS

// What a poll has found so far. Only the 'ok' case carries data, so TypeScript
// makes you check state before you can touch data.
export type PollResult<T> =
  | { state: 'checking' } // the first check hasn't come back yet
  | { state: 'starting' } // checks failed, but none has succeeded yet: the backend is probably still starting
  | { state: 'unreachable' } // the latest check failed, after an earlier one had succeeded
  | { state: 'ok'; data: T } // the latest check succeeded

// The results that carry no data are always these same objects, so a check that changes nothing re-renders nothing
const CHECKING = { state: 'checking' } as const
const STARTING = { state: 'starting' } as const
const UNREACHABLE = { state: 'unreachable' } as const

// One url being polled: its latest result, the components to tell when that changes, how to check again, and the
// timer that waits for the next check (undefined while a check is under way)
type Poll = {
  result: PollResult<unknown>
  listeners: Set<() => void>
  check: () => void
  timer: ReturnType<typeof setTimeout> | undefined
}

// The polls under way, by url. Components that ask for the same url share one poll, so a second list of the
// streams costs the backend nothing (listing a few hundred streams takes it over a second).
const polls = new Map<string, Poll>()

// Starts a poll's wait for its next check: the refresh rate after an answer, and 3 s while there is none, so that
// a long refresh rate does not keep the page waiting for a backend that has just come up
function wait(poll: Poll) {
  clearTimeout(poll.timer)
  poll.timer = setTimeout(poll.check, poll.result.state === 'ok' ? refreshMs : RETRY_MS)
}

// The components that show something that depends on the refresh rate itself (see useRefreshMs)
const rateListeners = new Set<() => void>()
const joinRate = (tell: () => void) => {
  rateListeners.add(tell)
  return () => {
    rateListeners.delete(tell)
  }
}

// The refresh rate in milliseconds, for a component that asks the backend in another way than usePolledJson and
// wants to ask again at the same rate (see useDebouncedPost). The component is rendered again when the rate changes.
export function useRefreshMs(): number {
  return useSyncExternalStore(joinRate, () => refreshMs)
}

// Sets how long the polls wait after an answer. The Settings window calls it when the settings arrive and on
// every change. Polls that are waiting start their wait again, so a shorter rate applies right away.
export function setRefreshSeconds(seconds: number) {
  if (seconds * 1000 === refreshMs) return
  refreshMs = seconds * 1000
  polls.forEach((poll) => {
    if (poll.timer !== undefined) wait(poll) // one with no timer is mid-check, and waits at the new rate after it
  })
  rateListeners.forEach((tell) => tell())
}

// Starts polling url: one check right away, then one each time the wait after the last check is over
function startPoll(url: string): Poll {
  const report = (result: PollResult<unknown>) => {
    if (polls.get(url) !== poll || poll.result === result) return // a stopped poll's late answer is dropped
    poll.result = result
    poll.listeners.forEach((tell) => tell())
  }
  const check = () => {
    poll.timer = undefined
    fetch(url)
      .then((response) => {
        // fetch only throws on network failures, not on server errors like 500,
        // so we check the HTTP status ourselves.
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      })
      .then((data: unknown) => report({ state: 'ok', data }))
      // Backend down, error, etc. Until the first success, a failure most likely means the backend is
      // still starting (it accepts no requests while it starts Acquirium); after that it means it went down.
      .catch(() => report(poll.result.state === 'checking' || poll.result.state === 'starting' ? STARTING : UNREACHABLE))
      // The wait starts once the check is answered, so a slow backend is never asked again before it has replied
      .finally(() => {
        if (polls.get(url) === poll) wait(poll)
      })
  }
  const poll: Poll = { result: CHECKING, listeners: new Set(), check, timer: undefined }
  polls.set(url, poll)
  check() // check once right away
  return poll
}

// Fetches JSON from url right away and then again and again (see wait), so the page shows new data and notices
// when the backend comes up or goes down. T is the shape of the JSON (see api/types.ts).
// A null url asks nothing, and the result stays 'checking': for a request that is only needed some of the time
// (a hook must be called on every render, so the component cannot just leave the call out).
export function usePolledJson<T>(url: string | null): PollResult<T> {
  // Joins the url's poll, starting it for the first component, and returns how to leave it; the poll stops when
  // its last component has left. useCallback keeps this function the same between renders, so React only
  // leaves and joins again when the url changes.
  const join = useCallback(
    (tell: () => void) => {
      if (url === null) return () => {} // nothing to join, so nothing to leave
      const poll = polls.get(url) ?? startPoll(url)
      poll.listeners.add(tell)
      return () => {
        poll.listeners.delete(tell)
        if (poll.listeners.size > 0) return
        clearTimeout(poll.timer)
        polls.delete(url)
      }
    },
    [url],
  )
  // useSyncExternalStore reads a value kept outside React (the poll's result) and renders the component again
  // whenever the poll tells it the value has changed
  return useSyncExternalStore(join, () => ((url === null ? undefined : polls.get(url)?.result) ?? CHECKING) as PollResult<T>)
}
