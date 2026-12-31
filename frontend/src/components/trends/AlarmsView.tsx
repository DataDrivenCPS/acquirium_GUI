import { useState } from 'react'
import type { EventsResponse, PlantEvent } from '../../api/types'
import type { PostResult } from '../../hooks/useDebouncedPost'
import DataTable, { type Column } from '../layout/DataTable'
import Window from '../layout/Window'
import { shortTime } from '../plot/chart'
import EventDetails from './EventDetails'
import type { Span } from './period'
import RangeBar from './RangeBar'
import { duration, lasted, SEVERITY_SIGN } from './span'

const COLUMNS: Column<PlantEvent>[] = [
  { header: 'When', cell: (event) => shortTime(Date.parse(event.start)) },
  {
    header: 'What',
    cell: (event) => (
      <>
        <span className={`track-sign track-sign--${event.severity}`} aria-hidden="true">
          {SEVERITY_SIGN[event.severity]}
        </span>{' '}
        {event.label}
      </>
    ),
  },
  { header: 'For', numeric: true, cell: (event) => duration(lasted(event)) },
]

type AlarmsViewProps = {
  span: Span | null
  onSpan: (from: string, to: string) => void
  events: PostResult<EventsResponse>
  chosen: PlantEvent | null // the event clicked last, here or over the plot; null for the first of the list
  onChoose: (event: PlantEvent) => void
  onPlot: (event: PlantEvent, points: string[]) => void
}

// The Alarms page: what happened in a stretch of time, as a list, and beside it everything about the one that is
// chosen. The buttons over the list narrow it to some kinds of events.
function AlarmsView({ span, onSpan, events, chosen, onChoose, onPlot }: AlarmsViewProps) {
  const [kinds, setKinds] = useState<string[]>([]) // the rules whose events are listed; none for all
  const found = events.state === 'ok' ? events.data : { events: [], notes: [], incomplete: [] }
  const reading = span !== null && events.state !== 'error' && !(events.state === 'ok' && events.asked === JSON.stringify(span))
  const all = [...new Map(found.events.map((event) => [event.rule, event])).values()] // one event of each kind
  const picked = kinds.filter((kind) => all.some((event) => event.rule === kind)) // a kind that is not in this range does not hide the others
  // Newest first, and what is only for information last
  const listed = found.events
    .filter((event) => picked.length === 0 || picked.includes(event.rule))
    .sort((a, b) => Number(a.severity === 'info') - Number(b.severity === 'info') || b.start.localeCompare(a.start))
  const event = chosen ?? listed[0]

  return (
    <div className="plant-page">
      <RangeBar span={span} onChange={onSpan} />
      <div className="alarms-columns">
        <Window title="What happened" area="events">
          {events.state === 'error' && <p className="text-error">{events.message}</p>}
          {all.length > 1 && (
            <div className="facet-options trends-views" role="group" aria-label="Kinds of events">
              {all.map(({ rule, label }) => (
                <button key={rule} type="button" className="facet-toggle" aria-pressed={picked.includes(rule)} onClick={() => setKinds(picked.includes(rule) ? picked.filter((kind) => kind !== rule) : [...picked, rule])}>
                  {label} <span className="facet-count">{found.events.filter((one) => one.rule === rule).length}</span>
                </button>
              ))}
            </div>
          )}
          {reading && <p className="muted">Looking for what happened…</p>}
          {!reading &&
            found.incomplete.map(({ label, since }) => (
              <p key={label} className="muted">
                {label}: only known since {shortTime(Date.parse(since))}. Choose a shorter range to see earlier ones.
              </p>
            ))}
          {events.state === 'ok' && (
            <DataTable columns={COLUMNS} rows={listed} rowKey={(one) => one.id} empty={reading ? '' : 'Nothing happened in this range.'} selected={(one) => one.id === event?.id} onRowClick={onChoose} />
          )}
        </Window>
        {event && <EventDetails key={event.id} event={event} onPlot={(points) => onPlot(event, points)} />}
      </div>
    </div>
  )
}

export default AlarmsView
