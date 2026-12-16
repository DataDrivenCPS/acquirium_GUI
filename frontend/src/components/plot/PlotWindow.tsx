import { useState } from 'react'
import type { SeriesRange, SeriesResponse, Stream } from '../../api/types'
import { localName, unitName } from '../../format'
import { useDebouncedPost } from '../../hooks/useDebouncedPost'
import { useWidth } from '../../hooks/useWidth'
import Window from '../layout/Window'
import { bucketName, mainKind, marginFor, toBoxTime, windowBetween } from './chart'
import SeriesChart, { LEFT, type Period, type Stretch } from './SeriesChart'
import './Plot.css'

// The ranges the plot offers by name, counted back from the newest reading of the picked streams
const RANGES: { id: SeriesRange; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
]

// What the plot shows: one of the named ranges, or the stretch of time between what the From and To boxes hold
// (kept as the text the boxes hold, '2026-12-01T00:00', so that a half-typed date is not lost)
type Choice = { range: SeriesRange } | { from: string; to: string }

// How wide a chart is drawn until its place on the page has been measured
const DEFAULT_WIDTH = 640
// The widest the margin left of the plots gets for the names of states; a longer name is cut short
const MAX_LEFT = 130

// Where a stream sits, to show after its name: the label of its equipment. '' when the plant model does not place
// the stream, and when its name already says it ("feed pump speed" on the feed pump).
function placeOf(stream: Stream, title: string): string {
  const place = stream.host === null ? '' : (stream.host_label ?? localName(stream.host))
  return title.toLowerCase().includes(place.toLowerCase()) ? '' : place
}

type PlotWindowProps = {
  streams: Stream[] // the streams to plot, in the order to stack their charts
  onRemove: (point: string) => void // told the stream whose chart's × was clicked
}

// The Plot window: the readings of the picked streams over time, one small chart per stream, stacked, all over
// the same stretch of time, so that what one sensor did can be compared with the next one down the line. Each
// chart has its own value axis: the streams need not share a unit, or a size. A stream whose readings are text
// (a valve's OFF and ON) gets a row for each state in place of a line.
// The stretch of time is a named range (the last day, week, month or year before the newest reading) or whatever
// the From and To boxes are set to. A drag across a chart sets them too: it zooms into the stretch dragged over,
// Undo zoom goes back one zoom and Reset zoom all of them. The backend sends one mean value per bucket of time, not every reading, and picks the
// size of a bucket to fit the stretch: 5 minutes for a day, a day for a year. Zooming in makes the buckets smaller.
function PlotWindow({ streams, onRemove }: PlotWindowProps) {
  const [choice, setChoice] = useState<Choice>({ range: 'day' })
  const [zoomedFrom, setZoomedFrom] = useState<Choice[]>([]) // what was shown before each zoom, oldest first: what Undo zoom goes back to
  const [hover, setHover] = useState<number | null>(null) // the time pointed at, shared by every chart
  const [band, setBand] = useState<Stretch | null>(null) // the stretch being dragged over in one chart, marked in all
  const [chartsRef, width] = useWidth<HTMLDivElement>(DEFAULT_WIDTH)

  // Sorted, so the same streams in another order ask nothing new. A null body asks nothing (see useDebouncedPost):
  // while no stream is picked, and while the boxes do not hold a stretch of time.
  // ('from' in choice asks which of the two kinds choice is; after it TypeScript knows which fields it has.)
  const points = streams.map((stream) => stream.point).sort()
  const asked = 'from' in choice ? windowBetween(choice.from, choice.to) : { range: choice.range }
  const body = points.length > 0 && asked !== null ? { points, ...asked } : null
  const result = useDebouncedPost<SeriesResponse>('/api/streams/series', body)
  // The hook keeps the last answer until the next one arrives, so the charts stay up while new readings are read.
  // `current` says whether that answer is for what is asked now; until it is, its lines are shown faded.
  const answer = result.state === 'ok' ? result.data : null
  const current = result.state === 'ok' && result.asked === JSON.stringify(body)
  const period: Period | null = answer && { start: Date.parse(answer.start), end: Date.parse(answer.end), everyMs: answer.every_seconds * 1000 }

  // The margin left of every plot. It holds the numbers of a value axis or, in a chart of text, the names of the
  // states, so it is as wide as the longest of those names needs, and the same in every chart: their times line up.
  const names = (answer?.series ?? []).flatMap((line) => (mainKind(line.times.length, line.states) === 'states' ? (line.states?.names ?? []) : []))
  const left = Math.min(Math.max(LEFT, marginFor(Math.max(0, ...names.map((name) => name.length)))), MAX_LEFT)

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
  // All the way back: to what was shown before the first zoom
  const resetZoom = () => show(zoomedFrom[0], [])

  // The time pointed at is kept as the start of its bucket, so every chart marks the same moment
  const pointAt = (time: number | null) => setHover(time === null || period === null ? null : Math.floor(time / period.everyMs) * period.everyMs)

  return (
    <Window title="Plot" area="plot">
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
        {'from' in choice && choice.from !== '' && choice.to !== '' && asked === null && <span className="text-error">From must be before To.</span>}
        {answer !== null && streams.length > 0 && (
          <span className="muted">
            Each point is the mean of {bucketName(answer.every_seconds)}.
            {names.length > 0 && ' A pale bar is a state held for the smaller part of that time.'} Drag across a chart to zoom in.
          </span>
        )}
      </div>
      {/* always on the page, so that its width can be measured before the first chart is drawn */}
      <div className="plot-charts" ref={chartsRef}>
        {streams.length === 0 ? (
          <p className="muted">Pick a stream in the list to plot its readings. Ctrl-click picks several.</p>
        ) : result.state === 'error' ? (
          <p className="text-error">{result.message}</p>
        ) : (
          streams.map((stream) => (
            <SeriesChart
              key={stream.point}
              title={stream.label ?? stream.point}
              detail={placeOf(stream, stream.label ?? stream.point)}
              unit={stream.unit === null ? '' : unitName(stream.unit)}
              series={answer?.series.find((line) => line.point === stream.point)}
              period={period}
              width={width}
              left={left}
              stale={!current}
              hover={hover}
              onHover={pointAt}
              band={band}
              onBand={setBand}
              onZoom={zoom}
              onRemove={() => onRemove(stream.point)}
            />
          ))
        )}
      </div>
    </Window>
  )
}

export default PlotWindow
