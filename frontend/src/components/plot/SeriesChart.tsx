import { bisectLeft, extent, line, scaleLinear, scaleTime, type ScaleTime } from 'd3'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useMemo, useState } from 'react'
import type { Series, SeriesStates } from '../../api/types'
import {
  bucketAt,
  laneLabel,
  lettersIn,
  type LinePoint,
  mainKind,
  mainState,
  readoutValue,
  shortTime,
  stateBars,
  stateStops,
  tickLabel,
  withGaps,
} from './chart'

// The height of the drawing of a line and the room around the plot inside it, in pixels: the left margin holds the
// numbers of the value axis (or the names of the states), the bottom one the times
const HEIGHT = 112
const MARGIN = { top: 8, right: 12, bottom: 22, left: 52 }
// The left margin of a chart that is given no other: the room the numbers of a value axis need
export const LEFT = MARGIN.left
// In the drawing of a stream of text: the height of the row of one state, and of the bar in it
const LANE = 16
const BAR = 10
// A drag shorter than this many pixels is taken as a click, not as a stretch of time to zoom into
const MIN_DRAG = 4

// A stretch of time: where it starts and where it ends
export type Stretch = [start: number, end: number]

// The stretch of time every chart of the plot shows, and the size of a bucket (see chart.ts for what a bucket is)
export type Period = { start: number; end: number; everyMs: number }

// A scale from a time to how far right it is in the drawing (see Drawing)
type TimeScale = ScaleTime<number, number>

type SeriesChartProps = {
  title: string // the stream's label
  detail: string // where the stream sits; '' when the plant model does not say
  unit: string // '' for a stream with no unit
  series: Series | undefined // undefined until the stream's readings have arrived
  period: Period | null // null until the first readings have arrived
  width: number // of the drawing, in pixels
  left?: number // the margin left of the plot, in pixels: the PlotWindow gives every chart the same one, so their times line up
  stale: boolean // the readings shown are an earlier answer's, and new ones are on their way
  hover: number | null // the time pointed at, in any chart of the plot; null while none is
  onHover: (time: number | null) => void
  band: Stretch | null // the stretch of time being dragged over, in any chart of the plot; null while none is
  onBand: (band: Stretch | null) => void
  onZoom: (start: number, end: number) => void // told the stretch of time a drag across the drawing ended on
  onRemove?: () => void // told when the × is clicked; without it there is no ×
}

// One stream's readings over time, under a heading with its name: numbers as a line, text (OFF, ON, Run) as a row
// for each state with a bar where the stream is in it. Where it changes state inside a bucket, the state it is in
// for most of the bucket has a solid bar and the others a pale one. Beside the name is a readout: what the stream read at the
// time pointed at (with the pointer, or with the arrow keys while the drawing has the focus) or, while no time is
// pointed at, its newest reading. The time pointed at is kept by the PlotWindow and shared by all its charts, so
// pointing at one chart reads out every stream at that moment. A drag across the drawing picks a stretch of time
// to zoom into, which is the PlotWindow's to do as well: every chart shows the same stretch.
function SeriesChart({ title, detail, unit, series, period, width, left = LEFT, stale, hover, onHover, band, onBand, onZoom, onRemove }: SeriesChartProps) {
  // The buckets' starts as numbers. useMemo keeps the list between renders (a move of the pointer renders the
  // chart again) and works it out anew only when the readings change.
  const times = useMemo(() => (series?.times ?? []).map((time) => Date.parse(time)), [series])
  const values = series?.values ?? []
  const states = series?.states ?? null
  const start = period?.start ?? 0
  const everyMs = period?.everyMs ?? 0
  // A stream is drawn as what fills more of the stretch of time: its numbers or its text (see mainKind)
  const kind = mainKind(times.length, states)
  const text = kind === 'states' ? states : null // the states to draw; null in a chart of numbers
  // Where the arrow keys stop: at the buckets of the line, or at the buckets in which a state begins
  const stops = useMemo(
    () => (text !== null ? stateStops(text).map((bucket) => start + bucket * everyMs) : times),
    [text, times, start, everyMs],
  )
  const at = hover === null ? -1 : bucketAt(times, hover, everyMs) // the bucket of the line pointed at; -1 for none
  // the number of the bucket pointed at, counted from the start of the stretch as the backend counts them; -1 for none
  const bucket = hover === null || everyMs === 0 ? -1 : Math.round((hover - start) / everyMs)
  const stamp = (time: number) => shortTime(time, undefined, everyMs < 60_000) // to the second for buckets shorter than a minute

  // Left and Right move the time pointed at to the stop before or after it, and Escape lets go of it
  const step = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onHover(null)
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || stops.length === 0) return
    event.preventDefault() // the arrow keys would scroll the page
    if (hover === null) {
      onHover(stops[stops.length - 1]) // nothing pointed at yet: start from the newest
      return
    }
    // bisectLeft finds, in a sorted list, the place of the first item that is not less than a value. Right goes to
    // the first stop after the bucket pointed at, Left to the last one before it.
    const next = event.key === 'ArrowRight' ? bisectLeft(stops, hover + everyMs) : bisectLeft(stops, hover) - 1
    onHover(stops[Math.min(Math.max(next, 0), stops.length - 1)])
  }

  // What the readout says: about the time pointed at or, while none is, about the newest reading
  let readout: ReactNode = null
  if (text !== null) {
    // of a bucket in which the state changes, the state it is in for most of it: zooming in shows the rest
    const said = hover === null ? text.newest : mainState(text, bucket)
    const time = <span className="chart-time">{stamp(hover ?? Date.parse(text.until))}</span>
    readout = said !== '' ? <><strong>{said}</strong> {time}</> : <>no reading {time}</>
  } else if (kind === 'numbers') {
    const shown = hover === null ? times.length - 1 : at // the bucket the readout is about
    readout =
      shown >= 0 ? (
        <>
          <strong>{readoutValue(values[shown])}</strong> {unit} <span className="chart-time">{stamp(times[shown])}</span>
        </>
      ) : (
        hover !== null && (
          <>
            no reading <span className="chart-time">{stamp(hover)}</span>
          </>
        )
      )
  }

  // A stream that has both numbers and text is drawn as one of them; this says that it has the other
  const also =
    kind === 'numbers' && states !== null
      ? { label: `+ text: ${states.names.join(', ')}`, title: `Also has text readings in this range (${states.names.join(', ')}), which are not drawn` }
      : text !== null && times.length > 0
        ? { label: '+ numbers', title: 'Also has numbers in this range, which are not drawn' }
        : null

  return (
    // a figure is a drawing with its caption; aria-label names it for screen readers (and for the tests)
    <figure className={`series-chart${stale ? ' series-chart--stale' : ''}`} aria-label={title}>
      <figcaption>
        <span className="chart-title">{title}</span>
        <span className="chart-detail">{detail}</span>
        {/* title is the text the browser shows when the pointer rests on the element */}
        {also && (
          <span className="chart-also" title={also.title}>
            {also.label}
          </span>
        )}
        {/* <output> is the element for a result that changes as the user does something; screen readers read out its changes */}
        <output className="chart-readout">{readout}</output>
        {onRemove && (
          <button type="button" className="chart-remove" aria-label={`Remove ${title} from the plot`} title="Remove from the plot" onClick={onRemove}>
            ×
          </button>
        )}
      </figcaption>
      {series === undefined || period === null ? (
        <p className="muted chart-empty">Loading…</p>
      ) : kind === 'none' ? (
        <p className="muted chart-empty">No readings in this range.</p>
      ) : (
        <Drawing
          label={
            text !== null
              ? `${title}: states ${text.names.join(', ')}`
              : `${title}: ${values.length} values from ${readoutValue(Math.min(...values))} to ${readoutValue(Math.max(...values))} ${unit}`.trim()
          }
          times={times}
          values={values}
          states={text}
          period={period}
          width={width}
          left={left}
          hover={hover}
          at={at}
          bucket={bucket}
          onHover={onHover}
          band={band}
          onBand={onBand}
          onZoom={onZoom}
          onKeyDown={step}
        />
      )}
      {text?.cut && (
        <p className="muted chart-note">
          Too many changes of state to read them all: the ones before {stamp(Date.parse(text.cut))} are left out. Zoom in to see them.
        </p>
      )}
    </figure>
  )
}

type DrawingProps = {
  label: string // what the drawing shows, in words, for screen readers
  times: number[]
  values: number[]
  states: SeriesStates | null // the states to draw in place of the line; null for a chart of numbers
  period: Period
  width: number
  left: number
  hover: number | null
  at: number // the bucket of the line pointed at; -1 for none
  bucket: number // the number of the bucket pointed at, for the states; -1 for none
  onHover: (time: number | null) => void
  band: Stretch | null
  onBand: (band: Stretch | null) => void
  onZoom: (start: number, end: number) => void
  onKeyDown: (event: KeyboardEvent) => void
}

// The drawing itself, as SVG (the browser's own format for line drawings). d3 only does the arithmetic here:
// where on the page a time and a value fall, which round numbers to put on the axes, and the path of the line.
// React writes the elements, like everywhere else on the page.
// This part is the same for numbers and for text: the time axis, the pointer and the keys, the stretch dragged
// over and the time pointed at. What goes in the plot is LinePlot's or Lanes's to draw.
function Drawing({ label, times, values, states, period, width, left, hover, at, bucket, onHover, band, onBand, onZoom, onKeyDown }: DrawingProps) {
  // Where the drag that is going on began, in pixels from the left edge of the drawing; null while none is.
  // Only this chart needs to know, so it is state of its own; the stretch dragged over goes to the PlotWindow.
  const [anchor, setAnchor] = useState<number | null>(null)
  const right = Math.max(width - MARGIN.right, left + 1)
  // A line gets a plot of a set height; a stream of text gets as many rows as it has states
  const bottom = states === null ? HEIGHT - MARGIN.bottom : MARGIN.top + states.names.length * LANE
  const height = bottom + MARGIN.bottom

  // A scale is a function from a value to a position in pixels: x from a time to how far right
  const x = scaleTime().domain([period.start, period.end]).range([left, right])
  const timeTicks = x.ticks(Math.max(2, Math.floor((right - left) / 110))) // a label every 110 pixels or so

  // how far right the pointer is inside the drawing, in pixels
  const place = (event: PointerEvent<SVGSVGElement>) => event.clientX - event.currentTarget.getBoundingClientRect().left
  // The stretch of time between two such places, whichever came first. invert() runs the scale backwards, from
  // pixels to a time; a place outside the plot counts as the edge of the plot.
  const stretch = (a: number, b: number): Stretch => {
    const timeAt = (pixels: number) => x.invert(Math.min(Math.max(pixels, left), right)).getTime()
    return [timeAt(Math.min(a, b)), timeAt(Math.max(a, b))]
  }

  const point = (event: PointerEvent<SVGSVGElement>) => {
    const time = x.invert(place(event)).getTime()
    onHover(time >= period.start && time <= period.end ? time : null)
    if (anchor !== null) onBand(Math.abs(place(event) - anchor) >= MIN_DRAG ? stretch(anchor, place(event)) : null)
  }
  // A drag starts with the main button down inside the plot
  const press = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || place(event) < left || place(event) > right) return
    // from here on the drawing gets this pointer's moves even outside its edges, until the button is let go
    event.currentTarget.setPointerCapture(event.pointerId)
    setAnchor(place(event))
  }
  const release = (event: PointerEvent<SVGSVGElement>) => {
    if (anchor === null) return
    drop()
    if (Math.abs(place(event) - anchor) >= MIN_DRAG) onZoom(...stretch(anchor, place(event)))
  }
  // Ends the drag with nothing zoomed
  const drop = () => {
    if (anchor === null) return
    setAnchor(null)
    onBand(null)
  }

  return (
    // tabIndex makes the drawing reachable with the Tab key, so the arrow keys can step through it
    <svg
      className="chart-plot"
      width={width}
      height={height}
      role="img"
      aria-label={label}
      tabIndex={0}
      onPointerDown={press}
      onPointerMove={point}
      onPointerUp={release}
      onPointerCancel={drop} // the browser took the pointer away, to scroll the page on a touch screen for one
      onPointerLeave={() => onHover(null)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') drop()
        onKeyDown(event)
      }}
      onBlur={() => onHover(null)}
    >
      {/* what comes first is drawn underneath: the stretch dragged over and the time pointed at lie under the readings */}
      {band && <rect className="chart-band" x={x(band[0])} y={MARGIN.top} width={x(band[1]) - x(band[0])} height={bottom - MARGIN.top} />}
      {timeTicks.map((tick) => (
        <text key={tick.getTime()} className="chart-tick" x={x(tick)} y={height - 6} textAnchor="middle">
          {tickLabel(tick)}
        </text>
      ))}
      {hover !== null && hover >= period.start && hover <= period.end && (
        <line className="chart-crosshair" x1={x(hover)} x2={x(hover)} y1={MARGIN.top} y2={bottom} />
      )}
      {states === null ? (
        <LinePlot x={x} times={times} values={values} everyMs={period.everyMs} left={left} right={right} bottom={bottom} at={at} />
      ) : (
        <Lanes x={x} states={states} period={period} left={left} right={right} at={bucket} />
      )}
    </svg>
  )
}

type LinePlotProps = {
  x: TimeScale
  times: number[]
  values: number[]
  everyMs: number
  left: number // the edges of the plot inside the drawing, in pixels
  right: number
  bottom: number
  at: number // the bucket pointed at; -1 for none
}

// The numbers of a stream: the value axis with its grid, the line, and a dot on the bucket pointed at
function LinePlot({ x, times, values, everyMs, left, right, bottom, at }: LinePlotProps) {
  // y is the scale from a reading to how far down it is. In SVG y counts from the top, so its range runs from the
  // bottom of the plot up to its top.
  const [low = 0, high = 0] = extent(values) // the smallest and the largest value
  const pad = low === high ? Math.abs(low) * 0.1 || 1 : 0 // a stream that never changes still needs some height to be drawn in
  const y = scaleLinear().domain([low - pad, high + pad]).nice(4).range([bottom, MARGIN.top]) // nice() widens the domain to round numbers

  const valueTicks = y.ticks(3)
  // tickFormat writes the ticks with as many decimals as their spacing needs; '~s' shortens large ones (10k, 1.5M)
  const valueLabel = y.tickFormat(3, Math.max(Math.abs(low), Math.abs(high)) >= 10000 ? '~s' : undefined)

  // line() turns points into the text of an SVG path ("M52,40L54,38..."); a point without a value ends one piece
  // of the line, and the next point with a value starts another
  const draw = line<LinePoint>()
    .defined((point) => point.value !== null)
    .x((point) => x(point.time))
    .y((point) => y(point.value ?? 0))

  return (
    // <> groups elements without adding one of its own
    <>
      {valueTicks.map((tick) => (
        <g key={tick}>
          <line className="chart-grid" x1={left} x2={right} y1={y(tick)} y2={y(tick)} />
          {/* dy moves the text down by a third of its height, which centers it on the line */}
          <text className="chart-tick" x={left - 8} y={y(tick)} dy="0.32em" textAnchor="end">
            {valueLabel(tick)}
          </text>
        </g>
      ))}
      <line className="chart-grid" x1={left} x2={right} y1={bottom} y2={bottom} />
      <path className="chart-line" d={draw(withGaps(times, values, everyMs)) ?? ''} />
      {at >= 0 && <circle className="chart-dot" cx={x(times[at])} cy={y(values[at])} r={4} />}
    </>
  )
}

type LanesProps = {
  x: TimeScale
  states: SeriesStates
  period: Period
  left: number
  right: number
  at: number // the number of the bucket pointed at; -1 for none
}

// The text of a stream: a row for each state it goes through, named at the left, with a bar over the buckets the
// stream is in that state. A bucket has one solid bar: that of the state the stream is in for most of it, the one
// the readout names. The other states seen in the bucket get a pale bar: a valve that is ON for a minute of a
// two-hour bucket is solid in the OFF row there and pale in the ON row. So no two rows are solid over the same
// time, a pale bar shows where to look, and zooming in until a bucket is shorter than the state lasts makes it solid.
// Which state is which is told by its row, so the bars need no colors of their own.
function Lanes({ x, states, period, left, right, at }: LanesProps) {
  const pointedAt = at >= 0 ? mainState(states, at) : '' // the state the readout names
  // useMemo keeps what stateBars returned for as long as `states` is the same object: pointing at a chart draws it
  // again many times a second, and the bars are the same each time
  const bars = useMemo(() => stateBars(states), [states])
  // Where a bucket begins, in pixels; one past the end of the stretch of time counts as its end
  const edge = (bucket: number) => x(Math.min(period.start + bucket * period.everyMs, period.end))

  return (
    <>
      {states.names.map((name, row) => {
        const y = MARGIN.top + row * LANE + LANE / 2 // the middle of the row
        const label = laneLabel(name, lettersIn(left))
        return (
          <g key={name}>
            <line className="chart-grid" x1={left} x2={right} y1={y} y2={y} />
            <text className={`chart-tick chart-lane${name === pointedAt ? ' chart-lane--at' : ''}`} x={left - 8} y={y} dy="0.32em" textAnchor="end">
              {label}
              {/* in SVG a <title> inside an element is what the browser shows when the pointer rests on it */}
              {label !== name && <title>{name}</title>}
            </text>
            {bars[row].map(({ first, last, main }) => (
              // at least 2 pixels wide: one bucket of a long stretch of time would be too thin to see
              <rect
                key={first}
                className={main ? 'chart-run' : 'chart-run chart-run--part'}
                x={edge(first)}
                y={y - BAR / 2}
                width={Math.max(edge(last + 1) - edge(first), 2)}
                height={BAR}
              />
            ))}
          </g>
        )
      })}
    </>
  )
}

export default SeriesChart
