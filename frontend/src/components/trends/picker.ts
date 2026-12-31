import type { Site, SiteView, Stream } from '../../api/types'

// The calculations behind the picker of the Plant trends page (PickerGrid.tsx): which streams are at which place and
// measure what, and what a click on a cell, a row or a column of the grid picks.

// The most streams that are plotted at once (MAX_SERIES in backend/acquirium_gui/series.py)
export const MAX_PICKED = 60

// The streams that can be picked: those with a place and a parameter, without the ones the site profile leaves out
export function pickable(streams: Stream[]): Stream[] {
  return streams.filter((stream) => !stream.hidden && stream.location != null && stream.parameter != null)
}

// The streams by cell of the grid. The key of a cell is its parameter and its place.
export type Cells = Map<string, Stream[]>
export const cellKey = (parameter: string, location: string) => JSON.stringify([parameter, location])
export function cellsOf(streams: Stream[]): Cells {
  const cells: Cells = new Map()
  for (const stream of pickable(streams)) {
    const key = cellKey(stream.parameter!, stream.location!)
    cells.set(key, [...(cells.get(key) ?? []), stream])
  }
  return cells
}

// Whether all, some or none of these streams are picked, as aria-pressed says it
export function pressed(streams: Stream[], picked: string[]): boolean | 'mixed' {
  const count = streams.filter((stream) => picked.includes(stream.point)).length
  return count === 0 ? false : count === streams.length ? true : 'mixed'
}

// The picks after a click on something that stands for these streams: all of them are added, or taken out when all
// were picked already
export function toggled(picked: string[], streams: Stream[]): string[] {
  const points = streams.map((stream) => stream.point)
  if (points.every((point) => picked.includes(point))) return picked.filter((point) => !points.includes(point))
  return [...picked, ...points.filter((point) => !picked.includes(point))]
}

// The streams of a ready-made selection
export function pointsOf(view: SiteView, streams: Stream[]): string[] {
  return pickable(streams)
    .filter((stream) => view.pick.some(({ parameter, locations }) => stream.parameter === parameter && (locations.length === 0 || locations.includes(stream.location!))))
    .map((stream) => stream.point)
}

// The picked streams in the order of their charts: one parameter after the other, each along the way of the water,
// so the same quantity before and after a step of the treatment is in charts below each other
export function charted(streams: Stream[], picked: string[], site: Site): Stream[] {
  const parameters = site.parameters.map((parameter) => parameter.id)
  const locations = site.locations.map((location) => location.id)
  const rank = (stream: Stream) => [parameters.indexOf(stream.parameter ?? ''), locations.indexOf(stream.location ?? ''), stream.number ?? 0]
  return streams
    .filter((stream) => picked.includes(stream.point))
    .sort((a, b) => {
      const [first, second] = [rank(a), rank(b)]
      const differs = first.findIndex((value, index) => value !== second[index])
      return differs < 0 ? (a.label ?? a.point).localeCompare(b.label ?? b.point) : first[differs] - second[differs]
    })
}
