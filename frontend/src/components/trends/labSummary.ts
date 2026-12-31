import { median } from 'd3'
import type { LabCheckRow } from '../../api/types'

// One line of the check against the lab: a lab stream, and how the sensor of the same place did against it. judged
// are the samples that could be compared, off is the median of how far off the sensor was (in %, below 0 for under
// the lab; null with nothing to compare), and within counts the ones inside the tolerance.
export type Summary = { point: string; label: string; rows: LabCheckRow[]; judged: LabCheckRow[]; off: number | null; within: number }

export function summaries(rows: LabCheckRow[]): Summary[] {
  const points = [...new Set(rows.map((row) => row.lab_point))]
  return points.map((point) => {
    const mine = rows.filter((row) => row.lab_point === point)
    const judged = mine.filter((row) => row.off_percent !== null)
    return { point, label: mine[0].lab_label, rows: mine, judged, off: median(judged, (row) => row.off_percent!) ?? null, within: judged.filter((row) => row.verdict === 'ok').length }
  })
}
