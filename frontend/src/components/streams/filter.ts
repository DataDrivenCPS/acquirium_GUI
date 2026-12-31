import type { Stream } from '../../api/types'
import { measureName, measureOf } from './measures'

// Whether a stream matches the filter box: every word must appear in one of its text fields, which are what it is,
// what it measures and where it sits
export function matchesFilter(stream: Stream, filter: string): boolean {
  const measure = measureOf(stream)
  const haystack = [stream.label, stream.point, stream.quantity_kind, stream.unit, stream.data_source, stream.substance, stream.host, stream.host_label, stream.host_type]
    .concat(measure === null ? [] : [measureName(measure)]) // so 'toc' finds a stream whose label does not say it
    .concat(stream.processes)
    .concat(stream.model_label ?? [], stream.aliases ?? []) // its other names: in the plant model and the control system
    .filter((field) => field !== null)
    .join(' ')
    .toLowerCase()
  return filter
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word)) // ''.split gives [''], and every string includes ''
}
