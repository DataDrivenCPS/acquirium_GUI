import { useState } from 'react'
import type { OverviewEvent, OverviewResponse, OverviewState, OverviewValue } from '../../api/types'
import { clockName, fromWall } from '../../clock'
import { useDebouncedPost } from '../../hooks/useDebouncedPost'
import { useRefreshMs } from '../../hooks/usePolledJson'
import { readoutValue, shortTime, toBoxTime } from '../plot/chart'
import Sparkline from './Sparkline'
import { duration, SEVERITY_SIGN } from './span'

const DAY = 86_400_000

type OverviewViewProps = {
  onPlot: (points: string[], at: number) => void // plot these streams up to this moment
  onEvents: (at: number, days: number, event?: OverviewEvent) => void // list what happened in the days up to it
}

// The Plant overview page: the whole plant at one moment, on one screen. What alarms are on, and for each part of the
// plant, in the order of the water, what it is doing and since when, and what it measures. It shows the newest reading
// and follows it, or any earlier moment, as the plant was then.
function OverviewView({ onPlot, onEvents }: OverviewViewProps) {
  const [chosen, setChosen] = useState<number | null>(null) // the moment to show; null for the newest reading
  const refreshMs = useRefreshMs()
  const answer = useDebouncedPost<OverviewResponse>('/api/overview', { at: chosen === null ? null : new Date(chosen).toISOString() }, 200, chosen === null ? refreshMs : null)
  const plant = answer.state === 'ok' ? answer.data : null
  const at = plant?.at ? Date.parse(plant.at) : null
  const reading = answer.state === 'loading' || (answer.state === 'ok' && answer.asked !== JSON.stringify({ at: chosen === null ? null : new Date(chosen).toISOString() }))
  const step = (days: number) => at !== null && setChosen((chosen ?? at) + days * DAY)

  return (
    <div className="plant-page">
      <div className="range-bar" role="group" aria-label="Moment">
        <button type="button" className="facet-toggle" aria-pressed={chosen === null} onClick={() => setChosen(null)}>
          Newest reading
        </button>
        <span className="plot-steps">
          <button type="button" aria-label="A day earlier" title="A day earlier" disabled={at === null} onClick={() => step(-1)}>
            ◀
          </button>
          <button type="button" aria-label="A day later" title="A day later" disabled={chosen === null} onClick={() => step(1)}>
            ▶
          </button>
        </span>
        <label className="plot-time">
          As it was on
          <input
            type="datetime-local"
            value={chosen !== null ? toBoxTime(chosen) : at !== null ? toBoxTime(at) : ''}
            onChange={(event) => {
              const wall = Date.parse(`${event.target.value}Z`) // what was typed is a time of the plant's clock
              if (!Number.isNaN(wall)) setChosen(fromWall(wall))
            }}
          />
        </label>
        {reading && <span className="muted">Reading the plant…</span>}
      </div>
      {answer.state === 'error' && <p className="text-error">{answer.message}</p>}
      {plant && at === null && <p className="muted">There are no readings up to this moment.</p>}
      {plant && at !== null && (
        <div className={reading ? 'overview overview--stale' : 'overview'}>
          <Moment at={at} newest={chosen === null} daysOld={plant.days_old} />
          <Alarms events={plant.events} days={plant.days} at={at} onEvents={onEvents} />
          <div className="overview-parts">
            {plant.parts.map((part) => (
              <section key={part.label} className="overview-part" aria-label={part.label}>
                <header>
                  <h3>{part.label}</h3>
                  <button type="button" className="overview-plot" title={`Plot everything of: ${part.label}`} onClick={() => onPlot([...part.states, ...part.values].map((one) => one.point), at)}>
                    Plot
                  </button>
                </header>
                {part.states.length > 0 && (
                  <table>
                    <tbody>
                      {part.states.map((state) => (
                        <StateRow key={state.point} state={state} at={at} onPlot={() => onPlot([state.point], at)} />
                      ))}
                    </tbody>
                  </table>
                )}
                {part.values.length > 0 && (
                  <table>
                    <tbody>
                      {part.values.map((value) => (
                        <ValueRow key={value.point} value={value} onPlot={() => onPlot([value.point], at)} />
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// Says which moment is shown and, for the newest reading, how old that is: a plant that stopped sending weeks ago
// must not look as if this were now
function Moment({ at, newest, daysOld }: { at: number; newest: boolean; daysOld: number }) {
  return (
    <p className="overview-moment">
      The plant at <strong>{shortTime(at)}</strong> ({clockName()})
      {newest && daysOld === 0 && ', the newest reading'}
      {newest && daysOld > 0 && (
        <>
          , the newest reading.{' '}
          <strong>
            <span className="track-sign track-sign--warning" aria-hidden="true">
              {SEVERITY_SIGN.warning}
            </span>{' '}
            Nothing has arrived for {daysOld} {daysOld === 1 ? 'day' : 'days'}.
          </strong>
        </>
      )}
    </p>
  )
}

type AlarmsProps = { events: OverviewEvent[]; days: number; at: number; onEvents: OverviewViewProps['onEvents'] }

// The alarms that are on, each a button to all about it, and how many there were in the days before
function Alarms({ events, days, at, onEvents }: AlarmsProps) {
  const on = events.filter((event) => event.on)
  const over = events.length - on.length
  // the color of the edge: whether anything is on, and whether it is more than for information
  const kind = on.length === 0 ? 'none' : on.every((event) => event.severity === 'info') ? 'info' : 'on'
  return (
    <section className={`overview-alarms overview-alarms--${kind}`} aria-label="Alarms">
      {on.length === 0 && <span>✓ No alarm is on.</span>}
      {on.map((event) => (
        <button key={event.id} type="button" className="overview-alarm" title={event.detail} onClick={() => onEvents(at, days, event)}>
          <span className={`track-sign track-sign--${event.severity}`} aria-hidden="true">
            {SEVERITY_SIGN[event.severity]}
          </span>{' '}
          <strong>{event.label}</strong> for {duration(at - Date.parse(event.start))}
        </button>
      ))}
      <button type="button" className="overview-more" onClick={() => onEvents(at, days)}>
        {over === 0 ? `Nothing else in the ${days} days before` : `${over} more in the ${days} days before`}
      </button>
    </section>
  )
}

// The name of a signal: a click plots it
function Name({ of, onPlot }: { of: OverviewState | OverviewValue; onPlot: () => void }) {
  return (
    <th scope="row">
      <button type="button" className="overview-name" title="Plot the days before" onClick={onPlot}>
        {of.label ?? of.point}
      </button>
    </th>
  )
}

function StateRow({ state, at, onPlot }: { state: OverviewState; at: number; onPlot: () => void }) {
  const since = state.since === null ? null : Date.parse(state.since)
  return (
    <tr>
      <Name of={state} onPlot={onPlot} />
      <td className="overview-state">{state.state ?? 'no reading'}</td>
      <td className="overview-since" title={since === null ? undefined : `Since ${shortTime(since)}${state.longer ? ' or before' : ''}`}>
        {since !== null && (state.longer ? `over ${Math.max(Math.round((at - since) / DAY), 1)} d` : duration(at - since))}
      </td>
    </tr>
  )
}

function ValueRow({ value, onPlot }: { value: OverviewValue; onPlot: () => void }) {
  const name = value.label ?? value.point
  // Why the value is not to be trusted, if so: it is old, or the sensor reads the same all day
  const doubt = value.late ? (value.time === null ? 'never read' : `last read ${shortTime(Date.parse(value.time)).slice(0, 10)}`) : value.still ? 'same all day' : null
  return (
    <tr className={doubt === null ? undefined : 'overview-doubt'}>
      <Name of={value} onPlot={onPlot} />
      <td className="overview-curve">{doubt ?? <Sparkline curve={value.curve} label={`${name} over the day before`} />}</td>
      <td className="overview-value">
        {value.value === null ? '—' : readoutValue(value.value)} <span>{value.unit}</span>
      </td>
    </tr>
  )
}

export default OverviewView
