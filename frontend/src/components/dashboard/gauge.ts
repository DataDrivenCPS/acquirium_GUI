// The small calculations behind a gauge (Gauge.tsx), apart from the drawing so that they can be tested alone

// The two ends of a gauge's scale
export type GaugeScale = { low: number; high: number }

// The scale of a gauge: from the lowest to the highest of the values (the means of a stream over a stretch of
// time), widened to hold the newest reading, which can lie outside means. null with nothing to go by.
export function gaugeScale(values: number[], newest: number | null): GaugeScale | null {
  const all = newest === null ? values : [...values, newest]
  return all.length === 0 ? null : { low: Math.min(...all), high: Math.max(...all) }
}

// The ends of a dial that were set by hand; one that is not set is left out
export type Limits = { low?: number; high?: number }

// The scale of a gauge with limits: each end is its limit where one is set, and where the stream has been (`been`,
// from gaugeScale) where not. null while an end is not known: no limit for it, and no history yet.
export function scaleWith(been: GaugeScale | null, limits: Limits): GaugeScale | null {
  const low = limits.low ?? been?.low
  const high = limits.high ?? been?.high
  return low === undefined || high === undefined ? null : { low, high }
}

// Which limit a value is past: 'above' the high one, 'below' the low one, or null (also for a limit that is not set)
export function beyond(value: number, limits: Limits): 'above' | 'below' | null {
  if (limits.high !== undefined && value > limits.high) return 'above'
  if (limits.low !== undefined && value < limits.low) return 'below'
  return null
}

// How far along its scale a value is, from 0 at the low end to 1 at the high end; null where that says nothing:
// with no scale, on one with no length (a stream that reads the same all the time), and on one whose low end is
// above its high end (a high limit set under where the stream has been)
export function gaugeFraction(value: number, scale: GaugeScale | null): number | null {
  if (scale === null || scale.high <= scale.low) return null
  return Math.min(Math.max((value - scale.low) / (scale.high - scale.low), 0), 1)
}

// A text reading as its state and the detail some units put after a bar: 'Run | Time Remaining: 00:29:45'
export function stateParts(text: string): { state: string; detail: string } {
  const [state, ...rest] = text.split(' | ')
  return { state: state.trim(), detail: rest.join(' | ').trim() }
}
