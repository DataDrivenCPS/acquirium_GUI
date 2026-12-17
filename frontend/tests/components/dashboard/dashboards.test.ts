import { beforeEach, describe, expect, it } from 'vitest'
import {
  type Dashboard,
  type KeptGauge,
  loadDashboards,
  type Panel,
  storeDashboards,
  withDashboard,
  withGauges,
  withLimits,
  withoutDashboard,
  withoutGauge,
  withoutPanel,
  withPanel,
} from '../../../src/components/dashboard/dashboards'

const TOC: Panel = { name: 'TOC train', points: ['plant:toc-in', 'plant:toc-out'], choice: { range: 'week' } }
const VALVE: Panel = { name: 'Backwash', points: ['plant:valve'], choice: { from: '2026-12-08T05:30', to: '2026-12-08T05:50' } }
const board = (name: string, panels: Panel[] = [], gauges: KeptGauge[] = []): Dashboard => ({ name, panels, gauges })
const PLANT = board('Plant', [TOC])
const LAB = board('Lab')
const EMPTY = [board('Dashboard')] // what there is before anything is kept
const KEY = 'acquirium-gui:dashboard'

describe('withDashboard and withoutDashboard', () => {
  it('adds an empty dashboard after the ones already there, spaces around its name aside', () => {
    expect(withDashboard([PLANT], ' Lab ')).toEqual([PLANT, LAB])
  })

  it('adds nothing under a name that is taken, or under no name', () => {
    expect(withDashboard([PLANT, LAB], 'Plant')).toEqual([PLANT, LAB])
    expect(withDashboard([PLANT], '  ')).toEqual([PLANT])
  })

  it('takes a dashboard off by its name, with what is on it', () => {
    expect(withoutDashboard([PLANT, LAB], 'Plant')).toEqual([LAB])
  })

  it('leaves an empty first dashboard when the last one is taken off', () => {
    expect(withoutDashboard([PLANT], 'Plant')).toEqual(EMPTY)
  })
})

describe('withPanel and withoutPanel', () => {
  it('adds a plot to the named dashboard, after the plots already there', () => {
    expect(withPanel([PLANT, LAB], 'Plant', VALVE)).toEqual([board('Plant', [TOC, VALVE]), LAB])
    expect(withPanel([PLANT, LAB], 'Lab', VALVE)).toEqual([PLANT, board('Lab', [VALVE])])
  })

  it('puts a plot in the place of the one already there under its name, spaces around the name aside', () => {
    expect(withPanel([board('Plant', [TOC, VALVE])], 'Plant', { ...VALVE, name: ' TOC train ' })).toEqual([board('Plant', [{ ...VALVE, name: 'TOC train' }, VALVE])])
  })

  it('takes a plot off the named dashboard only, and leaves its gauges', () => {
    const twice = [PLANT, board('Lab', [TOC], [{ point: 'plant:valve' }])]
    expect(withoutPanel(twice, 'Lab', 'TOC train')).toEqual([PLANT, board('Lab', [], [{ point: 'plant:valve' }])])
  })
})

describe('withGauges, withoutGauge and withLimits', () => {
  it('adds a gauge per stream to the named dashboard, after the gauges already there', () => {
    const one = withGauges([PLANT, LAB], 'Plant', ['plant:toc-in'])
    expect(one).toEqual([board('Plant', [TOC], [{ point: 'plant:toc-in' }]), LAB])
    expect(withGauges(one, 'Plant', ['plant:valve', 'plant:flow'])).toEqual([board('Plant', [TOC], [{ point: 'plant:toc-in' }, { point: 'plant:valve' }, { point: 'plant:flow' }]), LAB])
  })

  it('adds no second gauge for a stream that has one there, and keeps the limits of the first', () => {
    const limited = [board('Plant', [], [{ point: 'plant:toc-in', low: 0, high: 20 }])]
    expect(withGauges(limited, 'Plant', ['plant:toc-in', 'plant:valve', 'plant:valve'])).toEqual([board('Plant', [], [{ point: 'plant:toc-in', low: 0, high: 20 }, { point: 'plant:valve' }])])
  })

  it('takes a gauge off the named dashboard only', () => {
    const twice = [board('Plant', [TOC], [{ point: 'a' }, { point: 'b' }]), board('Lab', [], [{ point: 'a' }])]
    expect(withoutGauge(twice, 'Plant', 'a')).toEqual([board('Plant', [TOC], [{ point: 'b' }]), board('Lab', [], [{ point: 'a' }])])
  })

  it('sets the limits of one gauge of the named dashboard: both, one, or none again', () => {
    const start = [board('Plant', [], [{ point: 'a' }, { point: 'b', low: 1, high: 2 }]), board('Lab', [], [{ point: 'a' }])]
    const both = withLimits(start, 'Plant', 'a', { low: 0, high: 150 })
    expect(both).toEqual([board('Plant', [], [{ point: 'a', low: 0, high: 150 }, { point: 'b', low: 1, high: 2 }]), board('Lab', [], [{ point: 'a' }])])
    const high = withLimits(both, 'Plant', 'a', { high: 100 })
    expect(high[0].gauges[0]).toEqual({ point: 'a', high: 100 })
    expect('low' in high[0].gauges[0]).toBe(false) // a limit that is not set is not there at all
    expect(withLimits(high, 'Plant', 'a', {})[0].gauges[0]).toEqual({ point: 'a' })
  })
})

describe('loadDashboards and storeDashboards', () => {
  beforeEach(() => localStorage.clear())

  it('reads back what was stored, and an empty first dashboard before anything was', () => {
    expect(loadDashboards()).toEqual(EMPTY)
    const kept = [board('Plant', [TOC], [{ point: 'plant:valve' }, { point: 'plant:toc-in', low: 0, high: 20 }, { point: 'plant:flow', high: 5 }]), LAB]
    storeDashboards(kept)
    expect(loadDashboards()).toEqual(kept)
  })

  it('leaves out what is not a dashboard, a plot or a gauge, so a damaged entry cannot break the page', () => {
    localStorage.setItem(KEY, 'not json')
    expect(loadDashboards()).toEqual(EMPTY)
    const damagedPlots = [TOC, { name: 7 }, null, { name: 'no points', choice: { range: 'day' } }, { name: 'bad range', points: [], choice: { range: 'decade' } }, { name: 'half a window', points: ['a'], choice: { from: 'x' } }, VALVE]
    const damagedGauges = [{ point: 'a' }, { point: 3 }, null, 'text', { point: 'b', low: 'zero' }, { point: 'c', high: 9 }, { point: 'a', low: 1 }]
    localStorage.setItem(KEY, JSON.stringify([{ name: 'Plant', panels: damagedPlots, gauges: damagedGauges }, { name: 3, panels: [] }, { name: 'no plots' }, 'text', LAB]))
    expect(loadDashboards()).toEqual([board('Plant', [TOC, VALVE], [{ point: 'a' }, { point: 'c', high: 9 }]), LAB])
  })

  it('reads a dashboard kept before there were gauges as one without any', () => {
    localStorage.setItem(KEY, JSON.stringify([{ name: 'Plant', panels: [TOC] }]))
    expect(loadDashboards()).toEqual([PLANT])
  })

  it('turns a plot that was kept to be shown as gauges into a gauge per stream of it', () => {
    localStorage.setItem(KEY, JSON.stringify([{ name: 'Plant', panels: [{ ...TOC, view: 'gauges' }, { ...VALVE, view: 'charts' }] }]))
    expect(loadDashboards()).toEqual([board('Plant', [VALVE], [{ point: 'plant:toc-in' }, { point: 'plant:toc-out' }])])
  })

  it('puts the plots kept before there were several dashboards on the first one', () => {
    localStorage.setItem(KEY, JSON.stringify([TOC, VALVE]))
    expect(loadDashboards()).toEqual([board('Dashboard', [TOC, VALVE])])
  })
})
