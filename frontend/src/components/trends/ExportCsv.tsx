import { useState } from 'react'
import type { Stream } from '../../api/types'
import type { PlotPlace } from '../plot/PlotWindow'
import { exportUrl } from './exportUrl'

// What a row of the file can be: every reading, or the mean of a stretch of time (its seconds)
const STEPS = [
  { value: '', label: 'every reading' },
  { value: '60', label: '1-minute means' },
  { value: '3600', label: 'hourly means' },
  { value: '86400', label: 'daily means' },
]

// Downloads what is plotted as a CSV file: the picked streams over the stretch of time shown, a column for each. A
// plain link, so the browser saves the file as it arrives and a long one needs no memory of the page.
function ExportCsv({ streams, place: { period } }: { streams: Stream[]; place: PlotPlace }) {
  const [every, setEvery] = useState('')
  if (period === null || streams.length === 0) return null
  return (
    <span className="export-csv">
      <select aria-label="Rows of the CSV file" value={every} onChange={(event) => setEvery(event.target.value)}>
        {STEPS.map((step) => (
          <option key={step.value} value={step.value}>
            {step.label}
          </option>
        ))}
      </select>
      <a className="export-link" href={exportUrl(streams, period.start, period.end, every)} download>
        Export CSV
      </a>
    </span>
  )
}

export default ExportCsv
