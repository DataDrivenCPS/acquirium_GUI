import { describe, expect, it } from 'vitest'
import { sampleNear, valueDomain } from '../../../src/components/plot/chart'
import { exportUrl } from '../../../src/components/trends/exportUrl'
import { summaries } from '../../../src/components/trends/labSummary'
import { charted, pointsOf, pressed, toggled } from '../../../src/components/trends/picker'
import { aroundEvent, changed, duration, level } from '../../../src/components/trends/span'
import { BAF_1, BAF_2, CHECK, INF_TOC, INF_TOC_LAB, OUTAGE, PLANT, SITE } from '../../support/site'

describe('picker', () => {
  it('adds what a cell stands for, and takes it out again only when all of it was picked', () => {
    expect(toggled(['x'], [BAF_1, BAF_2])).toEqual(['x', 'BAF-1', 'BAF-2'])
    expect(toggled(['BAF-1'], [BAF_1, BAF_2])).toEqual(['BAF-1', 'BAF-2'])
    expect(toggled(['BAF-1', 'x', 'BAF-2'], [BAF_1, BAF_2])).toEqual(['x'])
  })
  it('says whether all, some or none are picked', () => {
    expect([['BAF-1', 'BAF-2'], ['BAF-1'], []].map((picked) => pressed([BAF_1, BAF_2], picked))).toEqual([true, 'mixed', false])
  })
  it('finds the streams of a ready-made view, without the hidden ones', () => {
    expect(pointsOf(SITE.views[0], PLANT)).toEqual(['lab-toc', 'INF-TOC'])
    expect(pointsOf(SITE.views[1], PLANT)).toEqual(['BAF-2', 'BAF-1'])
  })
  it('orders the charts by parameter, then along the water, then by unit, in whatever order they were picked', () => {
    expect(charted(PLANT, ['BAF-2', 'lab-baf', 'BAF-1', 'INF-TOC'], SITE).map((stream) => stream.point)).toEqual(['INF-TOC', 'lab-baf', 'BAF-1', 'BAF-2'])
  })
})

describe('events', () => {
  it('writes how long something took', () => {
    expect([40_000, 150_000, 5_400_000, 90_000_000, 0].map(duration)).toEqual(['40 s', '2 min', '1 h 30 min', '1 d 1 h', 'a moment'])
  })
  it('zooms to an event with at least an hour around it', () => {
    expect(aroundEvent(OUTAGE).map((time) => new Date(time).toISOString())).toEqual(['2026-09-01T09:00:00.000Z', '2026-09-01T11:30:00.000Z'])
  })
  it('tells a clear change of a signal from noise', () => {
    expect([changed(20, 5), changed(20, 19), changed('Run', 'Manual'), changed('Run', 'Run'), changed(null, 3), changed(0, 0.01)]).toEqual([true, false, true, false, true, false])
    expect([level(null, 'psi'), level(12.345, 'psi'), level('Run', null)]).toEqual(['no reading', '12.35 psi', 'Run'])
  })
})

describe('lab results', () => {
  it('sums up how a sensor does: the median, how many are within, and which could not be compared', () => {
    const [line] = summaries(CHECK.rows)
    expect([line.label, line.rows.length, line.judged.length, line.off, line.within]).toEqual(['Influent TOC (lab)', 3, 2, -11.5, 1])
  })
  it('finds the result close to the time pointed at', () => {
    const samples = [{ time: '2026-09-01T08:00:00Z', value: 1, below: false }, { time: '2026-09-01T09:00:00Z', value: 2, below: false }]
    expect(sampleNear(samples, Date.parse('2026-09-01T08:50:00Z'), 3_600_000)?.value).toBe(2)
    expect(sampleNear(samples, Date.parse('2026-09-01T12:00:00Z'), 3_600_000)).toBeNull()
  })
  it('keeps the lab results on the axis, and one wild reading from pressing the line flat', () => {
    expect(valueDomain([4, 5], [{ time: '', value: 10, below: false }])).toEqual([4, 10])
    expect(valueDomain([4, 5], [], [3.5, 4], [5, 9000])).toEqual([3.5, 6])
  })
})

it('asks for the file of the picked streams over the time shown', () => {
  const url = new URL(exportUrl([INF_TOC, INF_TOC_LAB], 0, 60_000, '3600'), 'http://x')
  expect([url.pathname, url.searchParams.getAll('point'), url.searchParams.get('start'), url.searchParams.get('end'), url.searchParams.get('every')]).toEqual([
    '/api/streams/export', ['INF-TOC', 'lab-toc'], '1970-01-01T00:00:00.000Z', '1970-01-01T00:01:00.000Z', '3600',
  ])
  expect(exportUrl([INF_TOC], 0, 1, '')).not.toContain('every')
})
