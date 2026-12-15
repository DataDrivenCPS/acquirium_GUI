import type { Stream } from '../../api/types'

// Whether a stream matches the filter box: every word must appear in one of its text fields, which are what it is,
// what it measures and where it sits
export function matchesFilter(stream: Stream, filter: string): boolean {
  const haystack = [stream.label, stream.point, stream.quantity_kind, stream.unit, stream.data_source, stream.substance, stream.host, stream.host_label, stream.host_type]
    .concat(stream.processes)
    .filter((field) => field !== null)
    .join(' ')
    .toLowerCase()
  return filter
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word)) // ''.split gives [''], and every string includes ''
}
