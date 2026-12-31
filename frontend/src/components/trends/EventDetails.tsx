import type { ContextResponse, PlantEvent } from '../../api/types'
import { useDebouncedPost } from '../../hooks/useDebouncedPost'
import DataTable, { type Column } from '../layout/DataTable'
import { shortTime } from '../plot/chart'
import { changed, duration, lasted, level, SEVERITY_SIGN } from './span'

type EventDetailsProps = {
  event: PlantEvent
  onPlot: (points: string[]) => void // plot these streams around the event
}

type Signal = ContextResponse['signals'][number]
const COLUMNS: Column<Signal>[] = [
  { header: 'Signal', cell: (signal) => signal.label },
  { header: '30 min before', cell: (signal) => level(signal.before, signal.unit) },
  // a value that clearly changed from the one before it is set in bold: that is where to look first
  { header: 'During', cell: (signal) => (changed(signal.before, signal.during) ? <strong>{level(signal.during, signal.unit)}</strong> : level(signal.during, signal.unit)) },
  { header: '30 min after', cell: (signal) => (changed(signal.during, signal.after) ? <strong>{level(signal.after, signal.unit)}</strong> : level(signal.after, signal.unit)) },
]

// Everything known about one event: what it means, what else was going on, what the signals that matter read before,
// during and after it (which says what set it off, and what ended it), and what the operators wrote around it.
function EventDetails({ event, onPlot }: EventDetailsProps) {
  const context = useDebouncedPost<ContextResponse>('/api/events/context', { rule: event.rule, start: event.start, end: event.end }, 0)
  const signals = context.state === 'ok' ? context.data.signals : []
  return (
    <section className={`event-details event-details--${event.severity}`} aria-label={`About: ${event.label}`}>
      <header>
        <h3>
          <span className={`track-sign track-sign--${event.severity}`} aria-hidden="true">
            {SEVERITY_SIGN[event.severity]}
          </span>{' '}
          {event.label}
        </h3>
        <span>
          {shortTime(Date.parse(event.start))} to {shortTime(Date.parse(event.end))} ({duration(lasted(event))})
        </span>
        <button type="button" disabled={signals.length === 0} onClick={() => onPlot(signals.map((signal) => signal.point))}>
          Show on the plot
        </button>
      </header>
      {event.why && <p>{event.why}</p>}
      {event.detail && <p>{event.detail}</p>}
      {event.related.length > 0 && <p>On when it started: {event.related.join(', ')}</p>}
      {context.state === 'loading' && <p className="muted">Reading the signals around it…</p>}
      {context.state === 'error' && <p className="text-error">{context.message}</p>}
      {signals.length > 0 && (
        <div className="event-signals">
          <DataTable columns={COLUMNS} rows={signals} rowKey={(signal) => signal.point} empty="" />
        </div>
      )}
      <h4>What the operators wrote</h4>
      {event.notes.length === 0 ? (
        <p className="muted">No note from around this time.</p>
      ) : (
        <ul className="event-notes">
          {event.notes.map((note, index) => (
            <li key={index} className={note.match ? 'event-note--match' : undefined}>
              <time>{shortTime(Date.parse(note.time))}</time> {note.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default EventDetails
