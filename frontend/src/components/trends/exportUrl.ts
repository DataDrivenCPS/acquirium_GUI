import type { Stream } from '../../api/types'

// The address of the CSV file of these streams from start to end (times in milliseconds); every is the seconds a row
// is the mean of, '' for a row for every reading
export function exportUrl(streams: Stream[], start: number, end: number, every: string): string {
  const query = new URLSearchParams({ start: new Date(start).toISOString(), end: new Date(end).toISOString(), ...(every === '' ? {} : { every }) })
  streams.forEach((stream) => query.append('point', stream.point))
  return `/api/streams/export?${query}`
}
