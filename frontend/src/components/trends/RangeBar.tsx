import { useState } from 'react'
import { toBoxTime, windowBetween } from '../plot/chart'
import type { Span } from './period'

const DAY = 86_400_000
// Lengths of time to look back from the end that is set
const LENGTHS = [
  { label: 'Week', days: 7 },
  { label: 'Month', days: 30 },
  { label: '3 months', days: 91 },
  { label: 'Year', days: 365 },
]

type RangeBarProps = {
  span: Span | null
  onChange: (from: string, to: string) => void // told the new ends, as the boxes hold them ('2026-09-01T00:00')
}

// Chooses the stretch of time of a page that has no plot: the two ends, a step back or forward, or a length up to the
// end that is set. The Plant trends page looks at the same stretch of time.
function RangeBar({ span, onChange }: RangeBarProps) {
  const ends = { from: span ? toBoxTime(Date.parse(span.start)) : '', to: span ? toBoxTime(Date.parse(span.end)) : '' }
  // What is typed while it is not a stretch of time yet (a half-typed date); null while the boxes show the span
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null)
  const boxes = draft ?? ends
  const type = (next: { from: string; to: string }) => {
    const whole = windowBetween(next.from, next.to) !== null
    setDraft(whole ? null : next)
    if (whole) onChange(next.from, next.to)
  }
  const go = (start: number, end: number) => {
    setDraft(null)
    onChange(toBoxTime(start), toBoxTime(end))
  }
  const [start, end] = span ? [Date.parse(span.start), Date.parse(span.end)] : [0, 0]
  return (
    <div className="range-bar" role="group" aria-label="Range">
      <span className="facet-options">
        {LENGTHS.map(({ label, days }) => (
          <button
            key={label}
            type="button"
            className="facet-toggle"
            title={`${label} up to the end that is set`}
            disabled={span === null}
            aria-pressed={span !== null && Math.abs(end - start - days * DAY) < DAY / 2}
            onClick={() => go(end - days * DAY, end)}
          >
            {label}
          </button>
        ))}
      </span>
      <span className="plot-steps">
        <button type="button" aria-label="Earlier" title="The same length of time, just before this" disabled={span === null} onClick={() => go(start - (end - start), start)}>
          ◀
        </button>
        <button type="button" aria-label="Later" title="The same length of time, just after this" disabled={span === null} onClick={() => go(end, end + (end - start))}>
          ▶
        </button>
      </span>
      <label className="plot-time">
        From
        <input type="datetime-local" value={boxes.from} onChange={(event) => type({ from: event.target.value, to: boxes.to })} />
      </label>
      <label className="plot-time">
        To
        <input type="datetime-local" value={boxes.to} onChange={(event) => type({ from: boxes.from, to: event.target.value })} />
      </label>
      {draft !== null && draft.from !== '' && draft.to !== '' && <span className="text-error">From must be before To.</span>}
    </div>
  )
}

export default RangeBar
