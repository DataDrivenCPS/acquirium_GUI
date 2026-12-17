import { useEffect, useState } from 'react'
import { postJson } from '../api/http'

// The latest answer. Only 'ok' carries data and only 'error' a message. A new answer replaces the
// old one only when it arrives, so the page keeps showing the last answer instead of flickering.
// asked is the body the answer is for, as JSON text: a caller that wants to mark an answer as out of date while
// the next one is on its way compares it with JSON.stringify of the body it asks now.
export type PostResult<T> =
  | { state: 'loading' } // no answer yet
  | { state: 'ok'; data: T; asked: string }
  | { state: 'error'; message: string }

// POSTs body to url whenever body changes, but only once it has stopped changing for delayMs
// ("debouncing"), so typing in a form sends one request instead of one per keystroke.
// A null body sends nothing, for a caller with nothing to ask yet; the last answer stays.
// With againMs, the same body is sent again each time that long has passed since the last answer (or error), for
// an answer that changes by itself, like the history of a stream up to its newest reading. null sends it once.
// T is the answer's shape.
export function useDebouncedPost<T>(url: string, body: unknown, delayMs = 300, againMs: number | null = null): PostResult<T> {
  const [result, setResult] = useState<PostResult<T>>({ state: 'loading' })
  // Compare bodies by their JSON text: a new object with the same content shouldn't trigger a request
  const payload = JSON.stringify(body)

  useEffect(() => {
    if (payload === 'null') return // Fixes: callers could not skip a request, so the Python window POSTed empty queries (a 400)
    let controller = new AbortController() // lets us cancel the request if body changes again
    let stopped = false // set when the body has changed or the component is gone: a late answer is then dropped
    let timer: ReturnType<typeof setTimeout>
    const send = () => {
      controller = new AbortController()
      postJson<T>(url, JSON.parse(payload), controller.signal)
        .then((data) => {
          if (!stopped) setResult({ state: 'ok', data, asked: payload })
        })
        .catch((error: Error) => {
          if (!stopped && error.name !== 'AbortError') setResult({ state: 'error', message: error.message })
        })
        // The wait starts once the request is answered, so a slow backend is never asked again before it has replied
        .finally(() => {
          if (!stopped && againMs !== null) timer = setTimeout(send, againMs)
        })
    }
    timer = setTimeout(send, delayMs)
    // React runs this before the next change's effect (and on unmount): drop the pending send,
    // and cancel a request already on its way so an old answer can't overwrite a newer one
    return () => {
      stopped = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [url, payload, delayMs, againMs])

  return result
}
