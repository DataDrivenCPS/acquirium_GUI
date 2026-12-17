import type { Stream } from '../../api/types'
import { localName } from '../../format'

// Where a stream sits, to show after its name: the label of its equipment. '' when the plant model does not place
// the stream, and when its name already says it ("feed pump speed" on the feed pump).
export function placeOf(stream: Stream, title: string): string {
  const place = stream.host === null ? '' : (stream.host_label ?? localName(stream.host))
  return title.toLowerCase().includes(place.toLowerCase()) ? '' : place
}
