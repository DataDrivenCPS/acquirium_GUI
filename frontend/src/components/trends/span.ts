import type { ContextSignal, PlantEvent } from '../../api/types'
import { readoutValue } from '../plot/chart'

// How long something took, in the two largest units that say something: '31 h 30 min', '9 d 1 h', '40 s'
export function duration(ms: number): string {
  const units: [name: string, size: number][] = [['d', 86_400_000], ['h', 3_600_000], ['min', 60_000], ['s', 1000]]
  const first = units.findIndex(([, size]) => ms >= size)
  if (first < 0) return 'a moment'
  const [name, size] = units[first]
  const count = Math.floor(ms / size)
  const next = units[first + 1]
  const rest = next ? Math.floor((ms - count * size) / next[1]) : 0
  return `${count} ${name}${rest > 0 && name !== 'min' ? ` ${rest} ${next[0]}` : ''}`
}

export const lasted = (event: PlantEvent) => Date.parse(event.end) - Date.parse(event.start)

// The stretch of time to look at an event in: it, with as long again on either side, but at least an hour and at
// most two days
export function aroundEvent(event: PlantEvent): [start: number, end: number] {
  const room = Math.min(Math.max(lasted(event), 3_600_000), 2 * 86_400_000)
  return [Date.parse(event.start) - room, Date.parse(event.end) + room]
}

// What a context signal read, to show in a cell
export function level(value: ContextSignal['before'], unit: string | null): string {
  if (value === null) return 'no reading'
  return typeof value === 'number' ? `${readoutValue(value)} ${unit ?? ''}`.trim() : value
}

// Whether a context signal clearly changed from one part to the next: another state, or a number that moved by more
// than a fifth
export function changed(before: ContextSignal['before'], after: ContextSignal['before']): boolean {
  if (before === null || after === null) return before !== after
  if (typeof before !== 'number' || typeof after !== 'number') return before !== after
  return Math.abs(after - before) > 0.2 * Math.max(Math.abs(before), Math.abs(after), 1e-9) && Math.abs(after - before) > 0.05
}

export const SEVERITY_SIGN = { alarm: '▲', warning: '◆', info: '●' } as const
