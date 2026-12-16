import type { Stream } from '../../api/types'
import { localName, processName, unitName } from '../../format'
import { measureName, measureOf } from './measures'

// One way to narrow the streams (a facet): its title, the value each stream has for it (null for none, a list for
// a stream that can have several), and how a value reads on its toggle button
export type Facet = { key: string; title: string; valueOf: (stream: Stream) => string | string[] | null; label: (value: string) => string }

// What the latest reading of a stream is; a status such as 'OFF' is text
const VALUE_KINDS: Record<string, string> = { number: 'Number', text: 'Text', none: 'No reading' }
// What kind of signal a stream is, which the class of its property says: a command is sent to the plant
// ('...ActuatableProperty'), a status takes one of a few named values ('Enumerated...'), and any other property is
// a measurement. A raw channel has no class, and so no kind.
const SIGNALS: Record<string, string> = { measurement: 'Measurement', status: 'Status', command: 'Command' }
function signalOf({ property_type }: Stream): string | null {
  if (!property_type) return null // also when the backend is older than the page and does not send the class
  return property_type.includes('Actuatable') ? 'command' : property_type.includes('Enumerated') ? 'status' : 'measurement'
}
// Whether the plant model describes a stream, or it is a raw channel that is only stored
const PLANT_MODEL: Record<string, string> = { described: 'Described', raw: 'Not described' }

// The facets of the Streams page, in the order they are shown: what a stream measures, where it sits, and the
// details of its data. To add one, add an entry here.
export const FACETS: Facet[] = [
  // one group per measured thing, such as TOC or pressure (see measures.ts)
  { key: 'measure', title: 'Measures', valueOf: measureOf, label: measureName },
  { key: 'signal', title: 'Signal', valueOf: signalOf, label: (kind) => SIGNALS[kind] ?? kind },
  { key: 'process', title: 'Process', valueOf: (stream) => stream.processes, label: processName },
  { key: 'host_type', title: 'Equipment type', valueOf: (stream) => stream.host_type, label: localName },
  { key: 'quantity_kind', title: 'Quantity kind', valueOf: (stream) => stream.quantity_kind, label: localName },
  { key: 'unit', title: 'Unit', valueOf: (stream) => stream.unit, label: unitName },
  {
    key: 'value',
    title: 'Latest value',
    valueOf: ({ latest_value }) => (latest_value === null ? 'none' : typeof latest_value === 'number' ? 'number' : 'text'),
    label: (kind) => VALUE_KINDS[kind] ?? kind,
  },
  { key: 'described', title: 'Plant model', valueOf: (stream) => (stream.described ? 'described' : 'raw'), label: (kind) => PLANT_MODEL[kind] ?? kind },
  { key: 'data_source', title: 'Source', valueOf: (stream) => stream.data_source, label: (source) => source },
]

// The values picked in each facet, by facet key. A facet with nothing picked does not narrow the list.
export type Picks = Record<string, string[]>

// What a stream with no value for a facet (no unit, say) is filed under, and how that button reads
export const NO_VALUE = ''
const NO_VALUE_LABEL = 'None'

// The values a stream is filed under in one facet: usually one, several for a stream on a unit with two processes,
// and NO_VALUE alone for a stream that has none. flat() makes one plain list of 'a' and of ['a', 'b'] alike.
function valuesOf(facet: Facet, stream: Stream): string[] {
  const values = [facet.valueOf(stream) ?? []].flat()
  return values.length > 0 ? values : [NO_VALUE]
}

// Whether a stream passes the picks: in every facet that has picks, it must have one of the picked values. So
// picking a second value in a facet widens the list, and picking in a second facet narrows it.
// `except` leaves one facet out, which is how that facet's own buttons are counted.
export function matchesPicks(stream: Stream, picks: Picks, except?: string): boolean {
  return FACETS.every((facet) => {
    const picked = picks[facet.key] ?? []
    return facet.key === except || picked.length === 0 || valuesOf(facet, stream).some((value) => picked.includes(value))
  })
}

// One toggle button: the value it stands for, how it reads, and how many streams picking it would show
export type FacetOption = { value: string; label: string; count: number }

// The buttons of one facet: every value some stream has (and every picked value, so a pick can always be taken
// off), sorted by name with None last. A button stays when the list narrows; only its count changes. The count is
// how many of `candidates` have the value: pass the streams that pass the search and the other facets' picks.
export function facetOptions(facet: Facet, streams: Stream[], candidates: Stream[], picked: string[] = []): FacetOption[] {
  const counts = new Map<string, number>()
  for (const value of picked) counts.set(value, 0)
  for (const stream of streams) for (const value of valuesOf(facet, stream)) counts.set(value, 0)
  for (const stream of candidates) for (const value of valuesOf(facet, stream)) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts]
    .map(([value, count]) => ({ value, label: value === NO_VALUE ? NO_VALUE_LABEL : facet.label(value), count }))
    .sort((a, b) => Number(a.value === NO_VALUE) - Number(b.value === NO_VALUE) || a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }))
}

// The picks after a click on one button: its value is added, or taken out if it was picked
export function togglePick(picks: Picks, key: string, value: string): Picks {
  const current = picks[key] ?? []
  return { ...picks, [key]: current.includes(value) ? current.filter((other) => other !== value) : [...current, value] }
}
