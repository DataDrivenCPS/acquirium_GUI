import { afterEach, describe, expect, it } from 'vitest'
import { clockName, fromWall, setClock, toWall } from '../src/clock'
import { tickLabel, timeTicks, toBoxTime, windowBetween } from '../src/components/plot/chart'

describe('the clock of the plant', () => {
  afterEach(() => setClock(null, '')) // back to this computer's zone, for the other tests

  it('shows a time as it is stored when the zone is UTC, wherever the browser is', () => {
    setClock('UTC', 'SCADA clock')
    expect(toBoxTime(Date.parse('2026-12-15T16:03:14Z'))).toBe('2026-12-15T16:03')
    expect(windowBetween('2026-12-15T16:03', '2026-12-15T17:00')).toEqual({ start: '2026-12-15T16:03:00.000Z', end: '2026-12-15T17:00:00.000Z' })
    expect(clockName()).toBe('SCADA clock')
  })

  it('goes to another zone and back, in winter, in summer and across the change between them', () => {
    setClock('America/Denver', '')
    expect(toBoxTime(Date.parse('2026-12-15T16:00:00Z'))).toBe('2026-12-15T09:00')
    expect(toBoxTime(Date.parse('2026-07-15T16:00:00Z'))).toBe('2026-07-15T10:00')
    for (const iso of ['2026-03-08T08:59:00Z', '2026-03-08T09:01:00Z', '2026-11-01T12:00:00Z']) {
      const time = Date.parse(iso)
      expect(fromWall(toWall(time))).toBe(time)
    }
  })

  it("puts the ticks of an axis on the plant's midnights", () => {
    setClock('America/Denver', '')
    const ticks = timeTicks(Date.parse('2026-12-01T00:00:00Z'), Date.parse('2026-12-05T00:00:00Z'), 4)
    expect(ticks.map((tick) => tick.toISOString().slice(11, 16))).toEqual(ticks.map(() => '07:00'))
    expect(tickLabel(ticks[0])).toBe('Dec') // the first of the month
    expect(tickLabel(ticks[1])).toBe('Dec 02')
  })
})
