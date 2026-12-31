import type { ConfigurationChange, ConfigurationResponse } from '../../api/types'
import type { PostResult } from '../../hooks/useDebouncedPost'
import DataTable, { type Column } from '../layout/DataTable'
import Window from '../layout/Window'
import { shortTime } from '../plot/chart'
import InUseChart from './InUseChart'
import type { Span } from './period'
import RangeBar from './RangeBar'

// How much is plotted before and after a change
const AROUND = 86_400_000

const COLUMNS: Column<ConfigurationChange>[] = [
  { header: 'When', cell: (change) => shortTime(Date.parse(change.time)) },
  {
    header: 'What changed',
    cell: (change) => (
      <ul className="change-items">
        {change.items.map((item) => (
          <li key={item.label}>
            {item.label}: {item.from} → <strong>{item.to}</strong>
          </li>
        ))}
      </ul>
    ),
  },
]

type ConfigurationViewProps = {
  span: Span | null
  onSpan: (from: string, to: string) => void
  configuration: PostResult<ConfigurationResponse>
  chosen: string | null // the id of the change that is looked at; null for the newest
  onChoose: (id: string) => void
  onPlot: (points: string[], around: [start: number, end: number]) => void
}

// The Configuration page: how the plant was run. Which of its parts were in use over a stretch of time, and every
// change of that or of a setting of the control system, beside what the operators wrote around then.
function ConfigurationView({ span, onSpan, configuration, chosen, onChoose, onPlot }: ConfigurationViewProps) {
  const waiting = span !== null && configuration.state !== 'error' && !(configuration.state === 'ok' && configuration.asked === JSON.stringify(span))
  const answer = configuration.state === 'ok' ? configuration.data : null
  const listed = answer ? [...answer.changes].reverse() : [] // newest first
  const change = listed.find((one) => one.id === chosen) ?? listed[0]
  const time = change ? Date.parse(change.time) : 0
  return (
    <div className="plant-page">
      <RangeBar span={span} onChange={onSpan} />
      <Window title="What was in use" area="in-use">
        {configuration.state === 'error' && <p className="text-error">{configuration.message}</p>}
        {waiting && <p className="muted">Looking for changes…</p>}
        {answer && (
          <>
            <InUseChart answer={answer} chosen={change?.id ?? null} onChoose={(one) => onChoose(one.id)} />
            <p className="muted in-use-key">A line is a change: click it. Hatched: nothing was recorded. A part that stopped only for a short time counts as in use.</p>
          </>
        )}
      </Window>
      {answer && (
        <div className="runs-columns">
          <Window title="Changes" area="runs">
            <DataTable columns={COLUMNS} rows={listed} rowKey={(one) => one.id} empty={waiting ? '' : 'Nothing was changed in this range.'} selected={(one) => one === change} onRowClick={(one) => onChoose(one.id)} />
          </Window>
          {change && (
            <section className="event-details" aria-label={`Change of ${shortTime(time)}`}>
              <header>
                <h3>{shortTime(time)}</h3>
                <button type="button" onClick={() => onPlot([...new Set(change.items.flatMap((item) => item.points))], [time - AROUND, Date.parse(change.until) + AROUND])}>
                  Show on the plot
                </button>
              </header>
              <ul className="change-items">
                {change.items.map((item) => (
                  <li key={item.label}>
                    {item.label}: {item.from} → <strong>{item.to}</strong>
                  </li>
                ))}
              </ul>
              <h4>What the operators wrote</h4>
              {change.notes.length === 0 ? (
                <p className="muted">Nothing around that time.</p>
              ) : (
                <ul className="event-notes">
                  {change.notes.map((note) => (
                    <li key={`${note.time} ${note.text}`}>
                      <time>{shortTime(Date.parse(note.time))}</time> {note.text}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  )
}

export default ConfigurationView
