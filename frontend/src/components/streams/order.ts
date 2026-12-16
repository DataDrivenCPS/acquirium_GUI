import type { Stream } from '../../api/types'

// How the Streams page lists its streams: by name, or in the order the water passes them
export type Order = 'name' | 'flow'

// Sorts after every placed stream; a stream the plant's flow does not reach has no position
const UNPLACED = Number.MAX_SAFE_INTEGER

// The streams in the order the water passes them, from the plant inlet on (the backend counts each stream's
// position; see flow.py there). Streams at the same place keep the order they came in, and so do the ones with no
// position, which go last. Returns a new list: sort() would reorder the one it is given.
export function alongTheFlow(streams: Stream[]): Stream[] {
  const position = (stream: Stream) => stream.flow_position ?? UNPLACED // ?? also covers a backend too old to send it
  return [...streams].sort((a, b) => position(a) - position(b))
}
