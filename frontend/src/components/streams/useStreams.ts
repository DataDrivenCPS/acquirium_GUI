import type { StreamsResponse } from '../../api/types'
import { type PollResult, usePolledJson } from '../../hooks/usePolledJson'

// The backend's list of streams, and the same list with the newest readings left out
const FULL = '/api/streams'
const QUICK = '/api/streams?readings=false'

// The list of streams, for the Streams window and the Streams page (which share the requests, see usePolledJson).
// Finding the newest reading of every stream can take Acquirium many seconds on a large plant, and nothing would
// be listed all that time. So until the first full answer is in, the list comes from a second, quick request that
// leaves the readings out. `valuesPending` is true while that is the list in `result`: its streams have no
// reading because none was read yet, not because there is none. Once the full list is in, the quick one is no
// longer asked for.
export function useStreams(): { result: PollResult<StreamsResponse>; valuesPending: boolean } {
  const full = usePolledJson<StreamsResponse>(FULL)
  const awaited = full.state === 'checking' || full.state === 'starting' // no full answer so far
  const quick = usePolledJson<StreamsResponse>(awaited ? QUICK : null)
  const valuesPending = awaited && quick.state === 'ok'
  return { result: valuesPending ? quick : full, valuesPending }
}
