import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilterRun, FilterRunsResponse } from '../../../src/api/types'
import { setClock } from '../../../src/clock'
import { broken, changed, clogged, filterSummary } from '../../../src/components/trends/filterRuns'
import RunsView from '../../../src/components/trends/RunsView'

const run = (day: number, fields: Partial<FilterRun> = {}): FilterRun => ({
  start: `2026-09-0${day}T00:00:00+00:00`,
  end: `2026-09-0${day + 1}T00:00:00+00:00`,
  hours: 24, volume: 2880, flow: 2, flows: [2, 2], valves: [50, 52], change_percent: -3.8,
  curve: [[0.5, 2, 50], [1.5, 2, 51], [2.5, 2, 52]],
  water: [], whole: [true, true], also: [], ...fields,
})
const TOC = { label: 'TOC', unit: 'mg/L', lab: [10, 8] as [number, number], sensor: [7, null] as [number, null], grams: 109 }
const ANSWER: FilterRunsResponse = {
  flow_unit: 'GPM', volume_unit: 'gal', area: null, area_unit: 'ft²', clogged_percent: 10,
  units: [
    { label: 'Filter 1', points: ['state-1', 'flow-1', 'valve-1'], runs: [run(1), run(2, { water: [TOC] }), run(3, { whole: [true, false] })] },
    { label: 'Filter 2', points: ['state-2', 'flow-2', 'valve-2'], runs: [run(1), run(2, { valves: [60, 80], change_percent: -25, also: [{ state: 'Standby', hours: 12 }] }), run(3)] },
    { label: 'Filter 3', points: ['state-3', 'flow-3'], runs: [] },
  ],
}
const SPAN = { start: '2026-09-01T00:00:00.000Z', end: '2026-09-05T00:00:00.000Z' }
const show = (answer = ANSWER, onPlot = vi.fn()) => {
  render(<RunsView span={SPAN} onSpan={vi.fn()} runs={{ state: 'ok', data: answer, asked: JSON.stringify(SPAN) }} onPlot={onPlot} />)
  return { user: userEvent.setup(), onPlot }
}
// the name of a row in plain spaces: the table keeps a number and its unit on one line with a space that does not break
const plain = (expected: string | RegExp) => (name: string) => { const text = name.replace(/\s/g, ' '); return typeof expected === 'string' ? text === expected : expected.test(text) }
const region = (name: string) => within(screen.getByRole('region', { name }))

describe('the page of the filter runs', () => {
  beforeEach(() => setClock('UTC', 'Plant clock'))
  afterEach(() => setClock(null, ''))

  it('sums up each filter by the middle of its runs, and leaves out one that was not in use', () => {
    show()
    expect(screen.getByRole('row', { name: plain('Filter 1 3 24 h 2,880 gal 50 → 50 % -3.8 % -3.8 % from 2026-09-01 none') })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('row', { name: plain(/^Filter 2 3 24 h .* -25.0 % from 2026-09-02 ▲ 1 of 3$/) })).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /Filter 3/ })).not.toBeInTheDocument()
  })

  it('opens on the newest whole run, with what went in and came out', () => {
    show()
    const chosen = region('Filter 1, run from 2026-09-02 00:00')
    expect(chosen.getByRole('row', { name: plain('TOC (mg/L) 10 8 -20.0 % 7 — — 109 g') })).toBeInTheDocument()
    expect(region('Runs of Filter 1').getAllByRole('row')[1]).toHaveTextContent('2026-09-03 00:00over 24 h') // newest first; this one has no end yet
  })

  it('lists the runs of the filter that is clicked, marks the ones that ended clogged, and plots one', async () => {
    const { user, onPlot } = show()
    await user.click(screen.getByRole('row', { name: plain(/^Filter 2/) }))
    await user.click(region('Runs of Filter 2').getByRole('row', { name: plain('2026-09-02 00:00 24 h 2,880 gal 60 → 80 % ▲ -25.0 % Standby 12 h') }))
    await user.click(region('Filter 2, run from 2026-09-02 00:00').getByRole('button', { name: 'Show on the plot' }))
    expect(onPlot).toHaveBeenCalledWith(['state-2', 'flow-2', 'valve-2'], [Date.UTC(2026, 8, 2), Date.UTC(2026, 8, 3)])
  })

  it('draws the run over the others, and reads both charts out at the hour the arrow keys are on', () => {
    show()
    expect(screen.getAllByRole('img').map((img) => img.getAttribute('aria-label'))).toEqual(['Valve open: this run and 2 others by the hours since the backwash', 'Flow: this run and 2 others by the hours since the backwash'])
    const drawing = screen.getAllByRole('img')[0]
    fireEvent.keyDown(drawing, { key: 'ArrowLeft' }) // from the end
    expect(screen.getByRole('figure', { name: 'Valve open' })).toHaveTextContent('52 % 3 h after the backwash')
    fireEvent.keyDown(drawing, { key: 'ArrowLeft' })
    expect(screen.getByRole('figure', { name: 'Valve open' })).toHaveTextContent('51 %')
    expect(screen.getByRole('figure', { name: 'Flow' })).toHaveTextContent('2 GPM 2 h after the backwash')
    fireEvent.keyDown(drawing, { key: 'Escape' })
    expect(screen.getByRole('figure', { name: 'Flow' })).not.toHaveTextContent('after the backwash')
  })

  it('shows the load where the area of a filter is known', () => {
    show({ ...ANSWER, area: 0.5 })
    expect(region('Runs of Filter 1').getAllByRole('cell', { name: '4 GPM/ft²' })).toHaveLength(3)
  })

  it('says so when no filter was in use', () => {
    show({ ...ANSWER, units: [] })
    expect(screen.getByText('No filter was in use in this range.')).toBeInTheDocument()
  })
})

describe('the calculations of the filter runs', () => {
  it('counts a run as clogged by what it lost, or by a valve that has no more to give', () => {
    expect(clogged(run(1, { change_percent: -10 }), 10)).toBe(true)
    expect(clogged(run(1, { change_percent: -9.9 }), 10)).toBe(false)
    expect(clogged(run(1, { change_percent: 1, valves: [100, 100] }), 10)).toBe(true)
    expect(clogged(run(1, { change_percent: null, valves: [null, null] }), 10)).toBe(false)
  })

  it('takes the middle of whole runs only, and says nothing of a filter without any', () => {
    const summary = filterSummary({ label: 'x', points: [], runs: [run(1, { whole: [false, true], hours: 3 })] }, ANSWER)
    expect(summary).toMatchObject({ runs: 1, hours: null, volume: null, change: -3.8 })
  })

  it('works out a change only where both sides were measured', () => {
    expect(changed([10, 8])).toBeCloseTo(-20)
    expect(changed([null, 8])).toBeNull()
    expect(changed([0, 8])).toBeNull()
  })

  it('breaks a line where the filter was not in use', () => {
    expect(broken([[1, 5], [2, 5], [6, 5]])).toEqual([[1, 5], [2, 5], [5, null], [6, 5]])
    expect(broken([[1, 5]])).toEqual([[1, 5]])
  })
})
