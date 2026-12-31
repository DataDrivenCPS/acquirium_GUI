// The stretch of time the pages about the plant look at (Plant trends, Alarms, Lab check): two moments, in ISO 8601
export type Span = { start: string; end: string }

// Whether two stretches of time are the same for a reader. The backend starts a plot on a whole bucket, so what it
// answers begins a little before what was asked; that is not another stretch of time.
export function sameSpan(a: Span | null, b: Span): boolean {
  if (a === null) return false
  const length = Date.parse(a.end) - Date.parse(a.start)
  const apart = (one: string, other: string) => Math.abs(Date.parse(one) - Date.parse(other))
  return apart(a.start, b.start) + apart(a.end, b.end) < 0.02 * length
}
