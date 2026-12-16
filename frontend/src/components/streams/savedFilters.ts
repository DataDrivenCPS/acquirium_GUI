import type { Picks } from './facets'
import type { Order } from './order'

// The filters of the Streams page at one moment: the search text, the picked toggle buttons by facet, and what the
// Order box was set to (null while it was not touched)
export type Filters = { search: string; picks: Picks; order: Order | null }
// Filters kept under a name, to bring back with one click
export type SavedFilters = { name: string; filters: Filters }

// Where the browser keeps them (localStorage: per browser and per address of the page, with no backend involved)
const KEY = 'acquirium-gui:stream-filters'

// The same filters in one fixed form: no spaces around the search, no facet with nothing picked, and facets and
// picks in a fixed order. Two sets of filters that narrow the list alike have the same form.
function tidy({ search, picks, order }: Filters): Filters {
  const facets = Object.keys(picks)
    .filter((key) => picks[key].length > 0)
    .sort()
  return { search: search.trim(), picks: Object.fromEntries(facets.map((key) => [key, [...picks[key]].sort()])), order }
}

// Whether two sets of filters narrow and order the list alike
export function sameFilters(a: Filters, b: Filters): boolean {
  return JSON.stringify(tidy(a)) === JSON.stringify(tidy(b))
}

// The saved filters with these added under `name`, in place of any already saved under it; kept sorted by name
export function withSaved(saved: SavedFilters[], name: string, filters: Filters): SavedFilters[] {
  const entry = { name: name.trim(), filters: tidy(filters) }
  return [...withoutSaved(saved, entry.name), entry].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
}

// The saved filters without the ones under `name`
export function withoutSaved(saved: SavedFilters[], name: string): SavedFilters[] {
  return saved.filter((entry) => entry.name !== name)
}

// Whether a value read from the browser is saved filters. What is stored can be from an older version of the page,
// or edited by hand, so nothing about its shape is taken for granted (`unknown` makes TypeScript insist on the checks).
function isSaved(value: unknown): value is SavedFilters {
  if (typeof value !== 'object' || value === null) return false
  const { name, filters } = value as { name?: unknown; filters?: { search?: unknown; picks?: unknown; order?: unknown } }
  if (typeof name !== 'string' || typeof filters !== 'object' || filters === null) return false
  const { search, picks, order } = filters
  if (typeof search !== 'string' || typeof picks !== 'object' || picks === null) return false
  if (order !== null && order !== 'name' && order !== 'flow') return false
  return Object.values(picks).every((values) => Array.isArray(values) && values.every((one) => typeof one === 'string'))
}

// The filters saved in this browser; [] when there are none or they cannot be read
export function loadSaved(): SavedFilters[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter(isSaved) : []
  } catch {
    return [] // not JSON, or a browser that keeps nothing (private mode)
  }
}

// Keeps the saved filters in this browser for the next visit
export function storeSaved(saved: SavedFilters[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // a browser that keeps nothing: the filters stay saved until the page is closed
  }
}
