import type { ConfigurationChange, ConfigurationResponse } from '../../api/types'
import { useWidth } from '../../hooks/useWidth'
import { shortTime, tickLabel, timeTicks } from '../plot/chart'
import { duration } from './span'

// The room left of the bars for the names of the rows, in pixels
const NAMES = 76

type InUseChartProps = {
  answer: ConfigurationResponse
  chosen: string | null // the id of the change that is looked at
  onChoose: (change: ConfigurationChange) => void
}

// What was in use over time: a row for each unit with a bar while it was, and the level it ran at written in the bar.
// Hatched is the time in which nothing was recorded. A line over all rows is a change; a click on it says what changed.
function InUseChart({ answer: { start, end, parts, gaps, changes }, chosen, onChoose }: InUseChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>(900)
  const [from, to] = [Date.parse(start), Date.parse(end)]
  const share = (time: string | number) => Math.min(Math.max(((typeof time === 'number' ? time : Date.parse(time)) - from) / (to - from), 0), 1) * 100
  const stretch = (one: { start: string; end: string }) => ({ left: `${share(one.start)}%`, width: `${share(one.end) - share(one.start)}%` })
  const room = width - NAMES // of the bars, in pixels
  const said = (one: { start: string; end: string }) => `${shortTime(Date.parse(one.start))} to ${shortTime(Date.parse(one.end))} (${duration(Date.parse(one.end) - Date.parse(one.start))})`
  return (
    <div ref={ref} className="in-use" role="group" aria-label="What was in use">
      <div className="in-use-over" style={{ insetInlineStart: NAMES }}>
        {gaps.map((gap) => (
          <span key={gap.start} className="in-use-gap" style={stretch(gap)} title={`Nothing recorded, ${said(gap)}`} />
        ))}
        {changes.map((change) => (
          <button
            key={change.id}
            type="button"
            className="in-use-change"
            style={{ left: `${share(change.time)}%` }}
            aria-label={`Change, ${shortTime(Date.parse(change.time))}`}
            aria-pressed={change.id === chosen}
            title={`${shortTime(Date.parse(change.time))}\n${change.items.map((item) => `${item.label}: ${item.from} → ${item.to}`).join('\n')}`}
            onClick={() => onChoose(change)}
          />
        ))}
      </div>
      {parts.map((part) => (
        <div key={part.label} className="in-use-part">
          {part.rows.map((row) => (
            <div key={row.label} className="track-row">
              <span className="in-use-name" style={{ width: NAMES }}>
                {row.label}
              </span>
              <span className="track-line">
                {row.spans.map((span) => (
                  <span key={span.start} className="in-use-bar" role="img" aria-label={`${row.label} in use${span.text ? ` at ${span.text}` : ''}, ${said(span)}`} title={`${row.label}${span.text ? ` at ${span.text}` : ''}\n${said(span)}`} style={stretch(span)}>
                    {/* only where it fits: about 7 pixels for a letter */}
                    {span.text && ((share(span.end) - share(span.start)) / 100) * room > span.text.length * 7 + 8 && span.text}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
      ))}
      <div className="in-use-axis" style={{ marginInlineStart: NAMES }}>
        {timeTicks(from, to, Math.max(2, Math.floor(room / 110))).map((tick) => (
          <span key={tick.getTime()} style={{ left: `${share(tick.getTime())}%` }}>
            {tickLabel(tick)}
          </span>
        ))}
      </div>
    </div>
  )
}

export default InUseChart
