import { useState } from 'react'
import type { LabCheckResponse, LabCheckRow, Site } from '../../api/types'
import type { PostResult } from '../../hooks/useDebouncedPost'
import DataTable, { type Column } from '../layout/DataTable'
import Window from '../layout/Window'
import { readoutValue, shortTime } from '../plot/chart'
import { summaries, type Summary } from './labSummary'
import type { Span } from './period'
import RangeBar from './RangeBar'

// How far off a sensor was, with its sign: '-21.2 %'
const percent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)} %`

const VERDICTS: Record<LabCheckRow['verdict'], string> = {
  ok: '✓ within',
  off: '▲ off',
  held: 'sensor not measuring',
  'no reading': 'no sensor reading',
  'below detection': 'lab under its limit',
}

const SAMPLE_COLUMNS: Column<LabCheckRow>[] = [
  { header: 'Sampled', cell: (row) => shortTime(Date.parse(row.time)) },
  { header: 'Lab', numeric: true, cell: (row) => `${row.below ? '<' : ''}${readoutValue(row.lab)}` },
  { header: 'Sensor', numeric: true, cell: (row) => (row.sensor === null ? '—' : readoutValue(row.sensor)) },
  { header: 'Off by', numeric: true, cell: (row) => (row.off_percent === null ? '—' : percent(row.off_percent)) },
  { header: 'Verdict', cell: (row) => VERDICTS[row.verdict] },
  { header: 'Read from', cell: (row) => row.sensor_label },
]

const summaryColumns = (tolerance: number): Column<Summary>[] => [
  { header: 'Lab results of', cell: (line) => line.label },
  { header: 'Samples', numeric: true, cell: (line) => line.rows.length },
  { header: 'Sensor is off by (median)', numeric: true, cell: (line) => (line.off === null ? '—' : <strong>{percent(line.off)}</strong>) },
  { header: `Within ±${tolerance} %`, numeric: true, cell: (line) => (line.judged.length === 0 ? '—' : `${line.within} of ${line.judged.length}`) },
  {
    header: 'Not compared',
    cell: (line) => {
      const why = line.rows.filter((row) => row.off_percent === null).map((row) => VERDICTS[row.verdict])
      return [...new Set(why)].map((reason) => `${why.filter((one) => one === reason).length}× ${reason}`).join(', ') || '—'
    },
  },
]

type LabViewProps = {
  site: Site
  span: Span | null
  onSpan: (from: string, to: string) => void
  check: PostResult<LabCheckResponse>
  onPlot: (points: string[]) => void // plot these streams over the same stretch of time
}

// The Lab check page: how the sensors do against the lab in a stretch of time. For each lab result it shows what the
// sensor of the same place read around that time. A sensor that keeps to one side of the lab has drifted, or needs
// another calibration curve. A click on a line lists its samples below.
function LabView({ site, span, onSpan, check, onPlot }: LabViewProps) {
  const [open, setOpen] = useState<string | null>(null) // the lab stream whose samples are listed; null for the first
  const reading = span !== null && check.state !== 'error' && !(check.state === 'ok' && check.asked === JSON.stringify(span))
  // In the order of the picker: by parameter, then along the way of the water
  const place = (line: Summary) => [site.parameters.findIndex((one) => one.id === line.rows[0].parameter), site.locations.findIndex((one) => one.id === line.rows[0].location)]
  const lines = check.state !== 'ok' ? [] : summaries(check.data.rows).sort((a, b) => place(a)[0] - place(b)[0] || place(a)[1] - place(b)[1])
  const chosen = lines.find((line) => line.point === open) ?? lines[0]

  return (
    <div className="plant-page">
      <RangeBar span={span} onChange={onSpan} />
      <Window title="Sensors against the lab" area="lab">
        {check.state === 'error' && <p className="text-error">{check.message}</p>}
        {reading && <p className="muted">Comparing…</p>}
        {check.state === 'ok' && (
          <DataTable
            columns={summaryColumns(check.data.tolerance_percent)}
            rows={lines}
            rowKey={(line) => line.point}
            empty={reading ? '' : 'No lab results in this range that a sensor measures as well.'}
            selected={(line) => line.point === chosen?.point}
            onRowClick={(line) => setOpen(line.point)}
          />
        )}
      </Window>
      {check.state === 'ok' && chosen && (
        <Window
          title={`Samples: ${chosen.label}`}
          area="samples"
          actions={
            <button type="button" onClick={() => onPlot([...new Set([chosen.point, ...chosen.rows.map((row) => row.sensor_point)])])}>
              Show on the plot
            </button>
          }
        >
          <p className="muted">
            The sensor is the middle of its readings from {check.data.window_minutes} minutes before a sample to {check.data.window_minutes} minutes after it.
          </p>
          <DataTable columns={SAMPLE_COLUMNS} rows={chosen.rows} rowKey={(row) => row.time} empty="" />
        </Window>
      )}
    </div>
  )
}

export default LabView
