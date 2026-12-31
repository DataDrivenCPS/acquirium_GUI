import type { OperatorNote, PlantEvent } from '../../api/types'
import { shortTime } from '../plot/chart'
import { aroundEvent, duration, lasted } from './span'

type EventPeekProps = {
  looked: PlantEvent | OperatorNote // what was clicked in the track over the charts
  onZoom: (start: number, end: number) => void
  onDetails: (event: PlantEvent) => void
  onClose: () => void
}

// A few words about what was clicked in the track over the charts, right under it: for an event when it was, what the
// signals read and what an operator wrote; for a note the note. Everything else about an event is on the Alarms page.
function EventPeek({ looked, onZoom, onDetails, onClose }: EventPeekProps) {
  const event = 'rule' in looked ? looked : null // only an event comes from a rule
  const said = event ? event.notes.find((note) => note.match) : (looked as OperatorNote)
  return (
    <section className={`event-peek event-peek--${event?.severity ?? 'note'}`} aria-label={event ? `About: ${event.label}` : 'Operator note'}>
      <div>
        {event && (
          <p>
            <strong>{event.label}</strong> {shortTime(Date.parse(event.start))}, for {duration(lasted(event))}. {event.detail}
          </p>
        )}
        {said && (
          <p className="event-note-text">
            <time>{shortTime(Date.parse(said.time))}</time> {said.text}
          </p>
        )}
      </div>
      <span className="event-peek-buttons">
        {event && (
          <>
            <button type="button" onClick={() => onZoom(...aroundEvent(event))}>
              Zoom to it
            </button>
            <button type="button" onClick={() => onDetails(event)}>
              Details
            </button>
          </>
        )}
        <button type="button" className="chart-remove" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </span>
    </section>
  )
}

export default EventPeek
