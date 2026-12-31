import { type ReactNode, useEffect, useState } from 'react'
import type { SeriesRange, SeriesResponse, Stream } from '../../api/types'
import { unitOf } from '../../format'
import { useDebouncedPost } from '../../hooks/useDebouncedPost'
import { useRefreshMs } from '../../hooks/usePolledJson'
import { useWidth } from '../../hooks/useWidth'
import Window from '../layout/Window'
import { bucketName, type Choice, mainKind, marginFor, toBoxTime, valueDomain, windowBetween } from './chart'
import { placeOf } from './place'
import SeriesChart, { LEFT, type Period, RIGHT, type Shade, type Stretch } from './SeriesChart'
import './Plot.css'

// The ranges the plot offers by name, counted back from the newest reading of the picked streams
const RANGES: { id: SeriesRange; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
]

// How wide a chart is drawn until its place on the page has been measured
const DEFAULT_WIDTH = 640
// The widest the margin left of the plots gets for the names of states; a longer name is cut short
const MAX_LEFT = 130
// The margin left of the plots when a page adds something over them that needs room for names (see PlotDetail)
const DETAIL_LEFT = 178

type PlotWindowProps = {
  streams: Stream[] // the streams to plot, in the order to stack their charts
  onRemove?: (point: string) => void // told the stream whose chart's × was clicked; without it the charts have no ×
  title?: string // the name in its title bar
  start?: Choice // the stretch of time it opens with: the last day when not given
  empty?: string // what it says while it has no stream to plot
  actions?: ReactNode // buttons for its title bar
  saving?: PlotSaving // given, the title bar offers to keep the plot on a dashboard
  detail?: PlotDetail // given, the window shows more about its streams, and what the page adds
  live?: boolean // reads a named range again each time the Refresh Rate setting has passed, so it follows the newest readings
}

// Where the charts are and what they show, for something that is drawn over them on the same time axis or that is
// about the same stretch of time
export type PlotPlace = {
  period: Period | null // null until the first readings are in
  left: number // the margins of every plot, in pixels
  right: number
  zoom: (start: number, end: number) => void // shows this stretch of time; Undo zoom goes back
}

// What a page adds to the window. With it the charts also show the lowest and the highest reading of each bucket, and
// the lab results of a stream are drawn in the chart of the sensor that measures the same at the same place.
export type PlotDetail = {
  shades: Shade[] // stretches of time to mark in every chart
  // told the stretch of time shown, each time it is another one, and whether that is a zoom into a longer one
  onPeriod: (start: string, end: string, zoomed: boolean) => void
  zoomedTo?: { from: string; to: string } // opens zoomed into this part of `start`, which Undo zoom goes back to
  buttons?: (place: PlotPlace) => ReactNode // for the title bar
  above?: (place: PlotPlace) => ReactNode // between the toolbar and the charts
  below?: (place: PlotPlace) => ReactNode // under the charts
}

// What the window needs to offer keeping its plot on a dashboard (of the Dashboard page): a box to name the plot,
// a list of the dashboards when there are several, and a button
export type PlotSaving = {
  dashboards: string[] // the names of the dashboards there are
  open: string // the one a plot goes to unless another is chosen: the one open on the Dashboard page
  // told the dashboard, the plot's name, the points of its streams in the order of the charts, and its stretch of time
  onSave: (dashboard: string, name: string, points: string[], choice: Choice) => void
  // add the streams (their points, in the order of the charts) to that dashboard as gauges instead: one per stream
  onGauges: (dashboard: string, points: string[]) => void
}

const PICK_A_STREAM = 'Pick a stream in the list to plot its readings. Ctrl-click picks several.'

// The Plot window: the readings of the picked streams over time, one small chart per stream, stacked, all over
// the same stretch of time, so that what one sensor did can be compared with the next one down the line. Each
// chart has its own value axis: the streams need not share a unit, or a size. A stream whose readings are text
// (a valve's OFF and ON) gets a row for each state in place of a line.
// The stretch of time is a named range (the last day, week, month or year before the newest reading) or whatever
// the From and To boxes are set to. A drag across a chart sets them too: it zooms into the stretch dragged over,
// Undo zoom goes back one zoom and Reset zoom all of them. The backend sends one mean value per bucket of time, not every reading, and picks the
// size of a bucket to fit the stretch: 5 minutes for a day, a day for a year. Zooming in makes the buckets smaller.
function PlotWindow({ streams, onRemove, title = 'Plot', start = { range: 'day' }, empty = PICK_A_STREAM, actions, saving, detail, live = false }: PlotWindowProps) {
  const [choice, setChoice] = useState<Choice>(detail?.zoomedTo ?? start) // `start` counts once, when the window opens: after that the choice is the window's own
  const [name, setName] = useState('') // what is typed in the box that names the plot for a dashboard
  const [target, setTarget] = useState<string | null>(null) // the dashboard chosen in the list; null while it was not touched
  const [added, setAdded] = useState(false) // whether the plot was just added to a dashboard, to say so
  const [zoomedFrom, setZoomedFrom] = useState<Choice[]>(detail?.zoomedTo ? [start] : []) // what was shown before each zoom, oldest first: what Undo zoom goes back to
  const [sameScale, setSameScale] = useState(false) // whether charts of the same parameter have the same value axis
  const [hover, setHover] = useState<number | null>(null) // the time pointed at, shared by every chart
  const [band, setBand] = useState<Stretch | null>(null) // the stretch being dragged over in one chart, marked in all
  const [chartsRef, width] = useWidth<HTMLDivElement>(DEFAULT_WIDTH)

  // Sorted, so the same streams in another order ask nothing new. A null body asks nothing (see useDebouncedPost):
  // while no stream is picked, and while the boxes do not hold a stretch of time.
  // ('from' in choice asks which of the two kinds choice is; after it TypeScript knows which fields it has.)
  const points = streams.map((stream) => stream.point).sort()
  const asked = 'from' in choice ? windowBetween(choice.from, choice.to) : { range: choice.range }
  const body = points.length > 0 && asked !== null ? { points, ...asked, ...(detail ? { spread: true } : {}) } : null
  // A named range ends at the newest reading, so a live plot asks for it again and again; a stretch of time
  // between two moments stays what it is (also the one zoomed into: zooming in holds the picture still)
  const refreshMs = useRefreshMs()
  const result = useDebouncedPost<SeriesResponse>('/api/streams/series', body, 300, live && !('from' in choice) ? refreshMs : null)
  // The hook keeps the last answer until the next one arrives, so the charts stay up while new readings are read.
  // `current` says whether that answer is for what is asked now; until it is, its lines are shown faded.
  const answer = result.state === 'ok' ? result.data : null
  const current = result.state === 'ok' && result.asked === JSON.stringify(body)
  const period: Period | null = answer && { start: Date.parse(answer.start), end: Date.parse(answer.end), everyMs: answer.every_seconds * 1000 }

  // tells the page which stretch of time is shown, once the answer for it is in
  const onPeriod = detail?.onPeriod
  const [shownStart, shownEnd] = current ? [answer?.start, answer?.end] : []
  const zoomed = zoomedFrom.length > 0
  useEffect(() => {
    if (onPeriod && shownStart !== undefined && shownEnd !== undefined) onPeriod(shownStart, shownEnd, zoomed)
  }, [onPeriod, shownStart, shownEnd, zoomed])

  // The margin left of every plot. It holds the numbers of a value axis or, in a chart of text, the names of the
  // states, so it is as wide as the longest of those names needs, and the same in every chart: their times line up.
  const names = (answer?.series ?? []).flatMap((line) => (mainKind(line.times.length, line.states) === 'states' ? (line.states?.names ?? []) : []))
  const left = detail ? DETAIL_LEFT : Math.min(Math.max(LEFT, marginFor(Math.max(0, ...names.map((name) => name.length)))), MAX_LEFT)

  // What the From and To boxes hold: what was put in them or, for a named range, the stretch of time it turned out
  // to be, so that one end of it can be moved from there
  const boxes = 'from' in choice ? choice : { from: period ? toBoxTime(period.start) : '', to: period ? toBoxTime(period.end) : '' }
  const show = (next: Choice, before: Choice[]) => {
    setChoice(next)
    setZoomedFrom(before)
    setHover(null) // the time pointed at may not be in the new stretch of time
  }
  // A range or a box is a new start: there is no zoom to undo after it
  const choose = (next: Choice) => show(next, [])
  // The boxes hold whole minutes, so the start goes down to one and the end up: nothing dragged over is left out.
  // (toBoxTime drops the seconds, which rounds down.) A drag over what is already shown changes nothing.
  const zoom = (start: number, end: number) => {
    const next = { from: toBoxTime(start), to: toBoxTime(Math.ceil(end / 60_000) * 60_000) }
    if (next.from !== boxes.from || next.to !== boxes.to) show(next, [...zoomedFrom, choice])
  }
  const undoZoom = () => show(zoomedFrom[zoomedFrom.length - 1], zoomedFrom.slice(0, -1))
  // One whole length of what is shown earlier (-1) or later (1)
  const move = (by: -1 | 1) => {
    if (period === null) return
    const length = period.end - period.start
    choose({ from: toBoxTime(period.start + by * length), to: toBoxTime(period.end + by * length) })
  }
  const place: PlotPlace = { period, left, right: RIGHT, zoom }
  // The charts: one for each stream but, with detail, the results of a lab go in the chart of the sensor that
  // measures the same thing at the same place, when that is plotted too
  const sameThing = (a: Stream, b: Stream) => a.parameter === b.parameter && a.location === b.location && a.number === b.number
  const sensorOf = (lab: Stream) => streams.find((stream) => !stream.lab && sameThing(stream, lab))
  const charts = detail ? streams.filter((stream) => !stream.lab || sensorOf(stream) === undefined) : streams
  const lineOf = (stream: Stream) => answer?.series.find((line) => line.point === stream.point)
  const resultsOf = (stream: Stream) => (!detail ? [] : stream.lab ? [stream] : streams.filter((other) => other.lab && sensorOf(other)?.point === stream.point))
  // The value axis of each parameter, for charts on the same scale: it holds the values of all its charts. A
  // parameter with one chart needs none, and one without numbers has none.
  const scales = new Map<string, [low: number, high: number]>()
  const alike = charts.filter((stream) => stream.parameter != null && charts.some((other) => other !== stream && other.parameter === stream.parameter))
  for (const stream of sameScale ? alike : []) {
    const line = lineOf(stream)
    const samples = resultsOf(stream).flatMap((result) => lineOf(result)?.samples ?? [])
    const values = stream.lab ? [] : (line?.values ?? [])
    if (values.length + samples.length === 0) continue
    const [low, high] = valueDomain(values, samples, stream.lab ? [] : line?.lows, stream.lab ? [] : line?.highs)
    const [lowest, highest] = scales.get(stream.parameter!) ?? [low, high]
    scales.set(stream.parameter!, [Math.min(low, lowest), Math.max(high, highest)])
  }
  // All the way back: to what was shown before the first zoom
  const resetZoom = () => show(zoomedFrom[0], [])

  // The time pointed at is kept as the start of its bucket, so every chart marks the same moment
  const pointAt = (time: number | null) => setHover(time === null || period === null ? null : Math.floor(time / period.everyMs) * period.everyMs)

  // What adds the plotted streams to a dashboard: a list to say which one when there are several, then a box and
  // a button to add them as a plot under a name, and a button to add them as gauges, which need no name.
  // A form, so that Enter in the box adds the plot like its button does.
  const dashboard = saving && (target !== null && saving.dashboards.includes(target) ? target : saving.open)
  const plotted = streams.map((stream) => stream.point)
  const saveForm = saving && dashboard !== undefined && (
    <form
      className="plot-save"
      onSubmit={(event) => {
        event.preventDefault() // the browser would reload the page
        saving.onSave(dashboard, name.trim(), plotted, choice)
        setName('')
        setAdded(true)
      }}
    >
      {added && <span className="muted">Added.</span>}
      {saving.dashboards.length > 1 && (
        <select aria-label="Dashboard to add to" value={dashboard} onChange={(event) => setTarget(event.target.value)}>
          {saving.dashboards.map((one) => (
            <option key={one}>{one}</option>
          ))}
        </select>
      )}
      <input
        type="text"
        placeholder="Name this plot"
        aria-label="Name for this plot"
        value={name}
        onChange={(event) => {
          setName(event.target.value)
          setAdded(false)
        }}
      />
      {/* off while there is no name, and while there is nothing to plot (no stream, or boxes that hold no stretch of time) */}
      <button type="submit" disabled={name.trim() === '' || body === null} title="Keeps this plot on the Dashboard page: its streams and its stretch of time">
        Add as plot
      </button>
      {/* type="button": it is in the form for its place in the row, and must not send the form like a submit button */}
      <button
        type="button"
        disabled={plotted.length === 0}
        title="Puts a gauge on the Dashboard page for each of these streams: its newest reading on a dial"
        onClick={() => {
          saving.onGauges(dashboard, plotted)
          setAdded(true)
        }}
      >
        {plotted.length === 1 ? 'Add as gauge' : 'Add as gauges'}
      </button>
    </form>
  )

  return (
    <Window title={title} area="plot" actions={saveForm || actions || detail?.buttons ? <>{saveForm}{actions}{detail?.buttons?.(place)}</> : undefined}>
      <div className="window-toolbar">
        {/* the toggle buttons look like the ones of the Filters block (.facet-toggle in StreamsView.css) */}
        <div className="facet-options" role="group" aria-label="Range">
          {RANGES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="facet-toggle"
              title={`The last ${id} before the newest reading of the picked streams`}
              aria-pressed={!('from' in choice) && choice.range === id}
              onClick={() => choose({ range: id })}
            >
              {label}
            </button>
          ))}
        </div>
        {detail && (
          <span className="plot-steps">
            <button type="button" aria-label="Earlier" title="The same length of time, just before this" disabled={period === null} onClick={() => move(-1)}>
              ◀
            </button>
            <button type="button" aria-label="Later" title="The same length of time, just after this" disabled={period === null} onClick={() => move(1)}>
              ▶
            </button>
          </span>
        )}
        {/* a label around its box names it; datetime-local is the browser's own box for a date with a time */}
        <label className="plot-time">
          From
          <input type="datetime-local" value={boxes.from} onChange={(event) => choose({ from: event.target.value, to: boxes.to })} />
        </label>
        <label className="plot-time">
          To
          <input type="datetime-local" value={boxes.to} onChange={(event) => choose({ from: boxes.from, to: event.target.value })} />
        </label>
        {/* always there, and off while not zoomed in: buttons that came and went would move the charts */}
        <button type="button" title="Back to the stretch of time before the last zoom" disabled={zoomedFrom.length === 0} onClick={undoZoom}>
          Undo zoom
        </button>
        <button type="button" title="Back to the stretch of time before the first zoom" disabled={zoomedFrom.length === 0} onClick={resetZoom}>
          Reset zoom
        </button>
        {detail && (
          <label className="plot-time" title="Charts of the same parameter get the same value axis, to compare one place with another">
            <input type="checkbox" checked={sameScale} disabled={alike.length === 0} onChange={(event) => setSameScale(event.target.checked)} />
            Same scale
          </label>
        )}
        {'from' in choice && choice.from !== '' && choice.to !== '' && asked === null && <span className="text-error">From must be before To.</span>}
        {answer !== null && streams.length > 0 && (
          <span className="muted">
            {detail ? `Means of ${bucketName(answer.every_seconds)}, in a band from the lowest to the highest reading.` : `Each point is the mean of ${bucketName(answer.every_seconds)}.`}
            {!detail && names.length > 0 && ' A pale bar is a state held for the smaller part of that time.'} {detail ? 'Drag to zoom in.' : 'Drag across a chart to zoom in.'}
          </span>
        )}
      </div>
      {streams.length > 0 && detail?.above?.(place)}
      {/* always on the page, so that its width can be measured before the first chart is drawn */}
      <div className="plot-charts" ref={chartsRef}>
        {streams.length === 0 ? (
          <p className="muted">{empty}</p>
        ) : result.state === 'error' ? (
          <p className="text-error">{result.message}</p>
        ) : (
          charts.map((stream) => {
            const line = lineOf(stream)
            const results = resultsOf(stream)
            return (
            <SeriesChart
              key={stream.point}
              title={stream.label ?? stream.point}
              detail={placeOf(stream, stream.label ?? stream.point)}
              unit={unitOf(stream)}
              // a chart of lab results alone has no line: a few samples a week are points, not a course over time
              series={detail && stream.lab && line ? { ...line, times: [], values: [], lows: [], highs: [] } : line}
              samples={results.flatMap((result) => lineOf(result)?.samples ?? [])}
              shades={detail?.shades}
              scale={scales.get(stream.parameter ?? '')}
              period={period}
              width={width}
              left={left}
              stale={!current}
              hover={hover}
              onHover={pointAt}
              band={band}
              onBand={setBand}
              onZoom={zoom}
              onRemove={onRemove && (() => onRemove(stream.point))}
            />
            )
          })
        )}
      </div>
      {streams.length > 0 && detail?.below?.(place)}
    </Window>
  )
}

export default PlotWindow
