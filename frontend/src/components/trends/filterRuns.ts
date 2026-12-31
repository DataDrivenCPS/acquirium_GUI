import { median } from 'd3'
import type { FilterRun, FilterRunsResponse, FilterUnit } from '../../api/types'

// The calculations behind the page of the filter runs (RunsView.tsx). A run is the time from one backwash of a filter
// to the next.

// A valve open at least this far (in %) has no more to give: from there on a filter that clogs loses flow
const FULLY_OPEN = 99

const fullyOpen = (run: FilterRun) => run.valves[1] !== null && run.valves[1] >= FULLY_OPEN

// Whether a run ended with the filter clogged: it lost more permeability than the site profile allows, or its valve
// had nothing left to give
export const clogged = (run: FilterRun, percent: number) => fullyOpen(run) || (run.change_percent !== null && run.change_percent <= -percent)

// One line of the overview of the filters. hours, volume, load and change are of the middle run: the runs that began
// and ended with a backwash, so that one cut off by the end of the data does not count. valve is how far the valve was
// open after the first and after the last backwash: a filter that the backwash does not clean needs more each time.
// worst is the run that lost the most permeability.
export type FilterSummary = {
  unit: FilterUnit
  runs: number
  hours: number | null
  volume: number | null
  change: number | null
  valve: [first: number | null, last: number | null]
  worst: FilterRun | null
  clogged: number // how many runs ended clogged
}

export function filterSummary(unit: FilterUnit, answer: FilterRunsResponse): FilterSummary {
  const whole = unit.runs.filter((run) => run.whole[0] && run.whole[1])
  const judged = unit.runs.filter((run) => run.change_percent !== null).sort((a, b) => a.change_percent! - b.change_percent!)
  const opened = unit.runs.map((run) => run.valves[0]).filter((valve) => valve !== null)
  return {
    unit,
    runs: unit.runs.length,
    hours: median(whole, (run) => run.hours) ?? null,
    volume: median(whole, (run) => run.volume) ?? null,
    change: median(judged, (run) => run.change_percent) ?? null,
    valve: [opened[0] ?? null, opened[opened.length - 1] ?? null],
    worst: judged[0] ?? null,
    clogged: unit.runs.filter((run) => clogged(run, answer.clogged_percent)).length,
  }
}

// How much less (below 0) or more there is of something after the filter than before it, in %; null where one of the
// two was not measured
export function changed([before, after]: [number | null, number | null]): number | null {
  return before === null || after === null || before === 0 ? null : ((after - before) / before) * 100
}

// One line of a chart of runs: the hours since the backwash and a value
export type RunLine = [hour: number, value: number | null][]

// A line with a break wherever the filter was not in use, so that it does not run straight across the hours in standby
export function broken(line: RunLine): RunLine {
  const steps = line.slice(1).map(([hour], index) => hour - line[index][0])
  const usual = Math.min(...steps)
  return line.flatMap(([hour, value], index) => (index > 0 && steps[index - 1] > usual * 1.5 ? [[hour - usual, null], [hour, value]] : [[hour, value]]) as RunLine)
}
