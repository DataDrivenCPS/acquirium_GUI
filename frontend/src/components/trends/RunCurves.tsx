import { extent, line, quantile, scaleLinear } from 'd3'
import { type KeyboardEvent, type PointerEvent, useId } from 'react'
import { useWidth } from '../../hooks/useWidth'
import { readoutValue } from '../plot/chart'
import { broken, type RunLine } from './filterRuns'

// The size of the drawing and the room around the plot inside it, in pixels
const HEIGHT = 150
const MARGIN = { top: 8, right: 12, bottom: 34, left: 40 }

type RunCurvesProps = {
  title: string // what is drawn, such as 'Valve opening'
  unit: string
  chosen: RunLine // the run that is looked at
  others: RunLine[] // the other runs of the same filter, to compare it with
  hours: number // how far the axis goes
  hover: number | null // the hour pointed at, in this chart or the one beside it
  onHover: (hour: number | null) => void
}

// The runs of one filter on top of each other, each counted from its own backwash: the chosen one in color, the others
// pale behind it. A run that climbs away from the others clogged faster than usual. Pointing at the chart, or the arrow
// keys while it has the focus, reads out the chosen run.
function RunCurves({ title, unit, chosen, others, hours, hover, onHover }: RunCurvesProps) {
  const [ref, width] = useWidth<HTMLDivElement>(480)
  const clip = useId() // names the edges of the plot, which cut off what goes beyond the axes
  const right = Math.max(width - MARGIN.right, MARGIN.left + 1)
  const bottom = HEIGHT - MARGIN.bottom
  const x = scaleLinear().domain([0, hours]).range([MARGIN.left, right])

  // The axis leaves out the highest and lowest few of the values: in the hour in which the other filters are
  // backwashed each filter gets more water, and that would press the rest flat
  const inView = (lines: RunLine[]) => lines.flatMap((one) => one.filter(([hour, value]) => hour <= hours && value !== null).map(([, value]) => value!)).sort((a, b) => a - b)
  const ends = [inView([chosen]), inView(others)].filter((values) => values.length > 0).flatMap((values) => [quantile(values, 0.03)!, quantile(values, 0.97)!])
  const [low = 0, high = 1] = extent(ends)
  const pad = Math.max((high - low) * 0.15, Math.abs(high) * 0.01, 0.01)
  const y = scaleLinear().domain([low - pad, high + pad]).nice(4).range([bottom, MARGIN.top])

  const draw = line<RunLine[number]>()
    .defined(([, value]) => value !== null)
    .x(([hour]) => x(hour))
    .y(([, value]) => y(value ?? 0))

  const shown = chosen.filter(([hour, value]) => hour <= hours && value !== null)
  // the point of the chosen run nearest to the hour pointed at
  const at = hover === null || shown.length === 0 ? null : shown.reduce((best, one) => (Math.abs(one[0] - hover) < Math.abs(best[0] - hover) ? one : best))
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const hour = x.invert(event.clientX - event.currentTarget.getBoundingClientRect().left)
    onHover(hour >= 0 && hour <= hours ? hour : null)
  }
  const step = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onHover(null)
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || shown.length === 0) return
    event.preventDefault() // the arrow keys would scroll the page
    const index = at === null ? shown.length : shown.indexOf(at) + (event.key === 'ArrowRight' ? 1 : -1)
    onHover(shown[Math.min(Math.max(index, 0), shown.length - 1)][0])
  }

  return (
    <figure className="series-chart run-curves" aria-label={title}>
      <figcaption>
        <span className="chart-title">{title}</span>
        <span className="chart-detail">{unit}</span>
        <output className="chart-readout">
          {at && (
            <>
              <strong>{readoutValue(at[1]!)}</strong> {unit} <span className="chart-time">{Math.round(at[0])} h after the backwash</span>
            </>
          )}
        </output>
      </figcaption>
      <div ref={ref}>
        <svg
          className="chart-plot"
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${title}: this run and ${others.length} others by the hours since the backwash`}
          tabIndex={0}
          onPointerMove={point}
          onPointerLeave={() => onHover(null)}
          onKeyDown={step}
          onBlur={() => onHover(null)}
        >
          <clipPath id={clip}>
            <rect x={MARGIN.left} y={MARGIN.top} width={right - MARGIN.left} height={bottom - MARGIN.top} />
          </clipPath>
          {y.ticks(4).map((tick) => (
            <g key={tick}>
              <line className="chart-grid" x1={MARGIN.left} x2={right} y1={y(tick)} y2={y(tick)} />
              <text className="chart-tick" x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">
                {y.tickFormat(4)(tick)}
              </text>
            </g>
          ))}
          {x.ticks(Math.max(2, Math.floor((right - MARGIN.left) / 70))).map((tick) => (
            <text key={tick} className="chart-tick" x={x(tick)} y={bottom + 15} textAnchor="middle">
              {tick}
            </text>
          ))}
          <text className="chart-tick" x={(MARGIN.left + right) / 2} y={HEIGHT - 4} textAnchor="middle">
            hours since the backwash
          </text>
          <g clipPath={`url(#${clip})`}>
            {others.map((one, index) => (
              <path key={index} className="run-other" d={draw(broken(one)) ?? ''} />
            ))}
            {at && <line className="chart-crosshair" x1={x(at[0])} x2={x(at[0])} y1={MARGIN.top} y2={bottom} />}
            <path className="chart-line" d={draw(broken(chosen)) ?? ''} />
            {at && <circle className="chart-dot" cx={x(at[0])} cy={y(at[1]!)} r={4} />}
          </g>
        </svg>
      </div>
    </figure>
  )
}

export default RunCurves
