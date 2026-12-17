import { arc } from 'd3'
import { useState } from 'react'
import { readoutValue, shortTime } from '../plot/chart'
import { beyond, type GaugeScale, gaugeFraction, type Limits, stateParts } from './gauge'

// The drawing, in pixels: a half ring over a baseline, with the ends of the scale written under its two feet
const WIDTH = 180
const HEIGHT = 100
const RADIUS = 74 // of the outside of the ring
const THICK = 10
const CX = WIDTH / 2 // the centre of the ring: the middle of its baseline
const CY = 80

// d3's arc() gives the outline of a piece of a ring between two angles. It counts angles in radians, clockwise from
// 12 o'clock, so the half ring runs from 9 o'clock (-π/2) to 3 o'clock (π/2). A piece is given here as the two
// fractions of the scale it runs between: [0, 1] is the whole half ring.
const ring = arc<[number, number]>()
  .innerRadius(RADIUS - THICK)
  .outerRadius(RADIUS)
  .startAngle(([from]) => (from - 0.5) * Math.PI)
  .endAngle(([, to]) => (to - 0.5) * Math.PI)
  .cornerRadius(THICK / 2) // rounded ends

type GaugeProps = {
  title: string // the stream's name
  detail: string // where it sits; '' for nothing
  unit: string // '' for none
  value: number | string | null // the newest reading; null when there is none
  time: string | null // when it was read (ISO 8601)
  scale: GaugeScale | null // the ends of the dial; null while they are not known
  pending: boolean // whether the newest readings are still being read, so that no reading does not mean there is none
  limits?: Limits // the ends of the dial that were set by hand: they are marked, and the gauge says when the reading is past one
  onLimits?: (limits: Limits) => void // given, the gauge offers to set them
  onRemove?: () => void // given, the gauge has a button to take it off
}

// The two boxes that set the limits of a gauge. They open on the limits it has; an empty box is a limit that is
// not set. A form, so that Enter in a box sets like the button does.
// Escape closes them with nothing set.
function LimitBoxes({ title, limits, onSet, onCancel }: { title: string; limits: Limits; onSet: (limits: Limits) => void; onCancel: () => void }) {
  // What is typed is kept as text: a box that is being typed in can hold '-' or '', which are no numbers
  const [low, setLow] = useState(limits.low === undefined ? '' : String(limits.low))
  const [high, setHigh] = useState(limits.high === undefined ? '' : String(limits.high))
  const typed = (text: string) => (text.trim() === '' ? undefined : Number(text))
  const [from, to] = [typed(low), typed(high)]
  const wrong = Number.isNaN(from) || Number.isNaN(to) || (from !== undefined && to !== undefined && from >= to)
  return (
    <form
      className="gauge-limits"
      // a key pressed in a box is also heard here, on the form around it ("bubbling")
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel()
      }}
      onSubmit={(event) => {
        event.preventDefault() // the browser would reload the page
        if (wrong) return // Enter also submits a form whose button is off
        onSet({ ...(from === undefined ? {} : { low: from }), ...(to === undefined ? {} : { high: to }) })
      }}
    >
      {/* step="any" lets a number box take decimals; the browser's own check would refuse 0.5 otherwise */}
      {/* autoFocus: the first box takes the keyboard as soon as the boxes open */}
      <input type="number" step="any" placeholder="low" autoFocus aria-label={`Low limit of ${title}`} value={low} onChange={(event) => setLow(event.target.value)} />
      <input type="number" step="any" placeholder="high" aria-label={`High limit of ${title}`} value={high} onChange={(event) => setHigh(event.target.value)} />
      <button type="submit" disabled={wrong} title={wrong ? 'The low limit must be under the high one' : 'An empty box leaves that end to where the stream has been'}>
        Set
      </button>
    </form>
  )
}

// One gauge: the newest reading of a stream under its name. A number is written in the middle of a dial, a half
// ring that is filled as far as the number is along the scale, with the two ends of the scale under its feet. The
// ring's track is a pale step of the color of its filling, so the two read as one thing. A reading that is text
// (a valve's OFF, a unit's Run) is its state, written large, with no dial.
// The ends of the dial can be set by hand (its limits): a set end is written bolder, and the gauge says so in words
// when the reading is past one, since the dial itself only shows full or empty then.
function Gauge({ title, detail, unit, value, time, scale, pending, limits = {}, onLimits, onRemove }: GaugeProps) {
  const [setting, setSetting] = useState(false) // whether the boxes that set the limits are open
  const past = typeof value === 'number' ? beyond(value, limits) : null
  const end = (set: boolean) => (set ? 'chart-tick gauge-end--set' : 'chart-tick')
  let face
  if (typeof value === 'number') {
    const fraction = gaugeFraction(value, scale)
    const said = readoutValue(value)
    face = (
      // role="meter" is a value within a known range, which is how a screen reader gets the three numbers
      <div
        className="gauge-dial"
        role="meter"
        aria-label={title}
        aria-valuenow={value}
        aria-valuemin={scale?.low}
        aria-valuemax={scale?.high}
        aria-valuetext={unit === '' ? said : `${said} ${unit}`}
      >
        <svg width={WIDTH} height={HEIGHT} aria-hidden="true">
          <g transform={`translate(${CX},${CY})`}>
            <path className="gauge-track" d={ring([0, 1]) ?? ''} />
            {fraction !== null && fraction > 0 && <path className="gauge-fill" d={ring([0, fraction]) ?? ''} />}
          </g>
          <text className="gauge-value" x={CX} y={CY - 18} textAnchor="middle">
            {said}
          </text>
          <text className="chart-tick" x={CX} y={CY - 2} textAnchor="middle">
            {unit}
          </text>
          {scale !== null && (
            <>
              <text className={end(limits.low !== undefined)} x={CX - RADIUS + THICK / 2} y={CY + 15} textAnchor="middle">
                {readoutValue(scale.low)}
              </text>
              <text className={end(limits.high !== undefined)} x={CX + RADIUS - THICK / 2} y={CY + 15} textAnchor="middle">
                {readoutValue(scale.high)}
              </text>
            </>
          )}
        </svg>
      </div>
    )
  } else if (typeof value === 'string') {
    const { state, detail: after } = stateParts(value)
    face = (
      <div className="gauge-state">
        <strong>{state}</strong>
        {after !== '' && <span>{after}</span>}
      </div>
    )
  } else {
    face = <div className="gauge-state muted">{pending ? '…' : 'No reading'}</div>
  }
  return (
    <figure className="gauge" aria-label={title}>
      <figcaption>
        <span className="chart-title">{title}</span>
        {detail !== '' && <span className="muted">{detail}</span>}
      </figcaption>
      <div className="gauge-face">
        {face}
        {/* in the top right corner of the dial, which the half ring leaves empty */}
        {onRemove && (
          <button type="button" className="gauge-remove" aria-label={`Remove the gauge of ${title}`} title="Take this gauge off the dashboard" onClick={onRemove}>
            ×
          </button>
        )}
      </div>
      {/* the line is there without a time too, so that the gauges of a row keep their dials level */}
      <span className="chart-time gauge-time">{time === null ? '' : shortTime(Date.parse(time))}</span>
      {/* The last line: what there is to say about the limits and the button that sets them, or the boxes that set
          them once that button is clicked. It is there when it is empty too, like the line of the time, so that
          the gauges of a row keep their dials level. */}
      <div className="gauge-foot">
        {onLimits && setting ? (
          <LimitBoxes
            title={title}
            limits={limits}
            onSet={(next) => {
              onLimits(next)
              setSetting(false)
            }}
            onCancel={() => setSetting(false)}
          />
        ) : (
          <>
            {past !== null && <strong className="gauge-past">{past === 'above' ? 'above the high limit' : 'below the low limit'}</strong>}
            {/* limits are for a dial, so a reading that is text has none to set */}
            {onLimits && typeof value === 'number' && (
              <button type="button" className="gauge-limits-toggle" aria-label={`Limits of ${title}`} title="Set the low and the high end of this dial" onClick={() => setSetting(true)}>
                Limits
              </button>
            )}
          </>
        )}
      </div>
    </figure>
  )
}

export default Gauge
