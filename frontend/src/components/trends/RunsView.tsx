import { useState } from 'react'
import type { FilterRun, FilterRunsResponse, FilterUnit, FilterWater } from '../../api/types'
import type { PostResult } from '../../hooks/useDebouncedPost'
import DataTable, { type Column } from '../layout/DataTable'
import Window from '../layout/Window'
import { readoutValue, shortTime } from '../plot/chart'
import { changed, clogged, filterSummary, type FilterSummary, type RunLine } from './filterRuns'
import type { Span } from './period'
import RangeBar from './RangeBar'
import RunCurves from './RunCurves'

const NBSP = String.fromCharCode(160) // a space at which a line does not break
// A change with its sign: '-6.4 %'
const percent = (value: number | null) => (value === null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(1)} %`)
const hours = (value: number | null) => (value === null ? '—' : `${value >= 10 ? Math.round(value) : value.toFixed(1)}${NBSP}h`)
const valve = ([from, to]: [number | null, number | null]) => (from === null || to === null ? '—' : `${from.toFixed(0)} → ${to.toFixed(0)} %`)
const amount = (value: number | null, unit: string | null) => (value === null ? '—' : `${Math.round(value).toLocaleString('en-US')} ${unit ?? ''}`)
const reading = (value: number | null) => (value === null ? '—' : readoutValue(value))

// The flow for each unit of area, where the site profile gives the area of a filter
const loadColumn = <Row,>(answer: FilterRunsResponse, flow: (row: Row) => number | null): Column<Row>[] =>
  answer.area === null ? [] : [{ header: 'Load', numeric: true, cell: (row) => (flow(row) === null ? '—' : `${readoutValue(flow(row)! / answer.area!)} ${answer.flow_unit ?? ''}/${answer.area_unit}`) }]

const summaryColumns = (answer: FilterRunsResponse): Column<FilterSummary>[] => [
  { header: 'Filter', cell: (line) => line.unit.label },
  { header: 'Runs', numeric: true, cell: (line) => line.runs },
  { header: 'In use per run', title: 'The middle one of its runs from backwash to backwash', numeric: true, cell: (line) => hours(line.hours) },
  { header: 'Treated per run', title: 'The middle one of its runs from backwash to backwash', numeric: true, cell: (line) => amount(line.volume, answer.volume_unit) },
  { header: 'Valve after backwash', title: 'After the first → after the last backwash of the range. A valve that has to open further after each backwash: the backwash no longer cleans the filter', numeric: true, cell: (line) => valve(line.valve) },
  { header: 'Permeability', title: 'How it changed over a run: the middle one of its runs', numeric: true, cell: (line) => <strong>{percent(line.change)}</strong> },
  { header: 'Worst run', cell: (line) => (line.worst === null || line.worst.change_percent! >= 0 ? '—' : `${percent(line.worst.change_percent)} from ${shortTime(Date.parse(line.worst.start)).slice(0, 10)}`) },
  { header: 'Ended clogged', numeric: true, cell: (line) => (line.clogged === 0 ? 'none' : `▲ ${line.clogged} of ${line.runs}`) },
]

const runColumns = (answer: FilterRunsResponse): Column<FilterRun>[] => [
  { header: 'From', cell: (run) => `${run.whole[0] ? '' : 'before '}${shortTime(Date.parse(run.start))}` },
  { header: 'In use', numeric: true, cell: (run) => `${run.whole[0] && run.whole[1] ? '' : 'over '}${hours(run.hours)}` },
  { header: 'Treated', numeric: true, cell: (run) => amount(run.volume, answer.volume_unit) },
  ...loadColumn<FilterRun>(answer, (run) => run.flow),
  { header: 'Valve open', title: 'At the beginning → at the end of the run', numeric: true, cell: (run) => valve(run.valves) },
  {
    header: 'Permeability',
    numeric: true,
    cell: (run) => (
      <>
        {clogged(run, answer.clogged_percent) && '▲ '}
        {percent(run.change_percent)}
      </>
    ),
  },
  { header: 'Also', cell: (run) => run.also.map(({ state, hours: held }) => `${state} ${hours(held)}`).join(', ') || '—' },
]

const WATER_COLUMNS: Column<FilterWater>[] = [
  { header: 'Water', cell: (water) => `${water.label}${water.unit ? ` (${water.unit})` : ''}` },
  ...(['lab', 'sensor'] as const).flatMap((source): Column<FilterWater>[] => {
    const group = source === 'lab' ? 'Lab results' : 'Sensors'
    return [
      { header: 'In', group, numeric: true, cell: (water) => reading(water[source][0]) },
      { header: 'Out', group, numeric: true, cell: (water) => reading(water[source][1]) },
      { header: 'Change', group, numeric: true, cell: (water) => <strong>{percent(changed(water[source]))}</strong> },
    ]
  }),
  { header: 'Load', title: 'What went into it during the run: the water it treated times what was in it', numeric: true, cell: (water) => (water.grams === null ? '—' : `${readoutValue(water.grams)} g`) },
]

type RunsViewProps = {
  span: Span | null
  onSpan: (from: string, to: string) => void
  runs: PostResult<FilterRunsResponse>
  onPlot: (points: string[], around: [start: number, end: number]) => void // plot these streams, zoomed to a run
}

// The page of the filter runs: how each filter did from one backwash to the next. A line for each filter; a click on
// one lists its runs, and a click on a run draws it over the others and says what the water was like.
function RunsView({ span, onSpan, runs, onPlot }: RunsViewProps) {
  const [open, setOpen] = useState<string | null>(null) // the filter whose runs are listed; null for the first
  const [started, setStarted] = useState<string | null>(null) // the start of the run that is looked at; null for the newest
  const waiting = span !== null && runs.state !== 'error' && !(runs.state === 'ok' && runs.asked === JSON.stringify(span))
  const answer = runs.state === 'ok' ? runs.data : null
  const lines = (answer?.units ?? []).filter((unit) => unit.runs.length > 0).map((unit) => filterSummary(unit, answer!))
  const line = lines.find((one) => one.unit.label === open) ?? lines[0]
  const listed = line ? [...line.unit.runs].reverse() : []
  // the newest run that ended in the range: one that goes on after it may have nothing of the lab yet
  const run = listed.find((one) => one.start === started) ?? listed.find((one) => one.whole[1] && span !== null && Date.parse(one.end) <= Date.parse(span.end)) ?? listed[0]

  return (
    <div className="plant-page">
      <RangeBar span={span} onChange={onSpan} />
      <Window title="From one backwash to the next" area="filters">
        {runs.state === 'error' && <p className="text-error">{runs.message}</p>}
        {waiting && <p className="muted">Reading the runs…</p>}
        {answer && (
          <>
            <DataTable
              columns={summaryColumns(answer)}
              rows={lines}
              rowKey={(one) => one.unit.label}
              empty={waiting ? '' : 'No filter was in use in this range.'}
              selected={(one) => one === line}
              onRowClick={(one) => {
                setOpen(one.unit.label)
                setStarted(null)
              }}
            />
            <p className="muted">
              Permeability is the flow for each percent the valve is open, at the end of a run against its beginning. Below 0 the valve had to open further for the same flow: the filter clogged. ▲ marks more than{' '}
              {answer.clogged_percent} %, or a valve that is fully open.
            </p>
          </>
        )}
      </Window>
      {answer && line && run && (
        <div className="runs-columns">
          <Window title={`Runs of ${line.unit.label}`} area="runs">
            <DataTable columns={runColumns(answer)} rows={listed} rowKey={(one) => one.start} empty="" selected={(one) => one === run} onRowClick={(one) => setStarted(one.start)} />
          </Window>
          <Window
            title={`${line.unit.label}, run from ${shortTime(Date.parse(run.start))}`}
            area="run"
            actions={
              <button type="button" onClick={() => onPlot(line.unit.points, [Date.parse(run.start), Date.parse(run.end)])}>
                Show on the plot
              </button>
            }
          >
            <Curves unit={line.unit} run={run} answer={answer} />
            {run.water.length > 0 && <DataTable columns={WATER_COLUMNS} rows={run.water} rowKey={(water) => water.label} empty="" />}
          </Window>
        </div>
      )}
    </div>
  )
}

// The chosen run over the other runs of its filter: how far the valve was open, and the flow
function Curves({ unit, run, answer }: { unit: FilterUnit; run: FilterRun; answer: FilterRunsResponse }) {
  const [hover, setHover] = useState<number | null>(null)
  const others = unit.runs.filter((one) => one !== run)
  const pick = (one: FilterRun, column: 1 | 2): RunLine => one.curve.map((point) => [point[0], point[column]])
  const last = (one: FilterRun) => one.curve[one.curve.length - 1][0]
  // Room for the chosen run. A much longer one, from weeks without a backwash, does not squeeze it.
  const shared = { hours: Math.ceil(last(run) * 1.05), hover, onHover: setHover }
  return (
    <div className="run-charts">
      {unit.points.length > 2 && <RunCurves title="Valve open" unit="%" chosen={pick(run, 2)} others={others.map((one) => pick(one, 2))} {...shared} />}
      <RunCurves title="Flow" unit={answer.flow_unit ?? ''} chosen={pick(run, 1)} others={others.map((one) => pick(one, 1))} {...shared} />
      <p className="run-key">
        <span className="run-key-line" aria-hidden="true" /> this run <span className="run-key-line run-key-line--other" aria-hidden="true" /> the other runs of {unit.label} in the range
      </p>
    </div>
  )
}

export default RunsView
