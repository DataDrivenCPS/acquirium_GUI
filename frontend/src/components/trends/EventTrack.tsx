import type { OperatorNote, PlantEvent } from '../../api/types'
import { shortTime } from '../plot/chart'
import type { PlotPlace } from '../plot/PlotWindow'
import { duration, lasted, SEVERITY_SIGN } from './span'

type EventTrackProps = {
  place: PlotPlace // the time axis of the charts below, which the track shares
  events: PlantEvent[]
  notes: OperatorNote[]
  chosen: string | null // the id of the event that is looked at
  onChoose: (id: string) => void
  onNote: (note: OperatorNote) => void
}

// What happened, over the charts and on their time axis: a row for each kind of event with a bar for each time it was
// on, and a row with a mark for each operator note. A click on a bar or a mark shows what is known about it.
function EventTrack({ place: { period, left, right }, events: known, notes: written, chosen, onChoose, onNote }: EventTrackProps) {
  if (period === null) return null
  // Right after a zoom these are still those of the stretch before it: what lies outside would pile up at the edges
  const events = known.filter((event) => Date.parse(event.end) >= period.start && Date.parse(event.start) <= period.end)
  const notes = written.filter((note) => Date.parse(note.time) >= period.start && Date.parse(note.time) <= period.end)
  const kinds = [...new Map(events.map((event) => [event.rule, event])).values()]
  const share = (time: number) => Math.min(Math.max((time - period.start) / (period.end - period.start), 0), 1) * 100
  const row = (key: string, name: string, sign: string, tone: string, marks: React.ReactNode) => (
    <div key={key} className="track-row">
      <span className="track-name" style={{ width: left - 8 }} title={name}>
        <span className={`track-sign track-sign--${tone}`} aria-hidden="true">
          {sign}
        </span>{' '}
        {name}
      </span>
      <span className="track-line" style={{ marginInlineEnd: right }}>
        {marks}
      </span>
    </div>
  )
  return (
    <div className="track" role="group" aria-label="What happened">
      {kinds.map((kind) =>
        row(
          kind.rule,
          kind.label,
          SEVERITY_SIGN[kind.severity],
          kind.severity,
          events
            .filter((event) => event.rule === kind.rule)
            .map((event) => {
              const from = share(Date.parse(event.start))
              const what = `${event.label}, ${shortTime(Date.parse(event.start))}, ${duration(lasted(event))}`
              return (
                <button
                  key={event.id}
                  type="button"
                  className={`track-bar track-bar--${event.severity}`}
                  style={{ left: `${from}%`, width: `max(5px, ${share(Date.parse(event.end)) - from}%)` }}
                  aria-label={what}
                  aria-pressed={event.id === chosen}
                  title={event.detail ? `${what}\n${event.detail}` : what}
                  onClick={() => onChoose(event.id)}
                />
              )
            }),
        ),
      )}
      {notes.length > 0 &&
        row(
          'notes',
          'Operator notes',
          '✎',
          'note',
          notes.map((note, index) => (
            <button
              key={`${note.time} ${index}`}
              type="button"
              className="track-note"
              style={{ left: `${share(Date.parse(note.time))}%` }}
              aria-label={`Note, ${shortTime(Date.parse(note.time))}`}
              title={`${shortTime(Date.parse(note.time))}\n${note.text}`}
              onClick={() => onNote(note)}
            />
          )),
        )}
    </div>
  )
}

export default EventTrack
