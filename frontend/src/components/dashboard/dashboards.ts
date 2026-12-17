import type { SeriesRange } from '../../api/types'
import type { Choice } from '../plot/chart'
import type { Limits } from './gauge'

// One plot kept on a dashboard: its name, the streams it plots (their points, in the order of the charts) and the
// stretch of time it opens with
export type Panel = { name: string; points: string[]; choice: Choice }
// One gauge kept on a dashboard: the stream it shows (its point), and the ends of its dial where they were set by
// hand (`A & B` is a type with everything of both: a point, and the optional low and high of Limits)
export type KeptGauge = { point: string } & Limits
// One dashboard: its name, its plots and its gauges, each in the order they were added
export type Dashboard = { name: string; panels: Panel[]; gauges: KeptGauge[] }

// Where the browser keeps them (localStorage: per browser and per address of the page, with no backend involved)
const KEY = 'acquirium-gui:dashboard'
const RANGES: SeriesRange[] = ['day', 'week', 'month', 'year']
// There is always a dashboard to add to: this empty one, until one is made or when the last is deleted
const FIRST = 'Dashboard'
const untouched = (): Dashboard[] => [{ name: FIRST, panels: [], gauges: [] }]

// The dashboards with an empty one added under `name`, after the others; unchanged when the name is taken or blank
export function withDashboard(dashboards: Dashboard[], name: string): Dashboard[] {
  const added = name.trim()
  return added === '' || dashboards.some((dashboard) => dashboard.name === added) ? dashboards : [...dashboards, { name: added, panels: [], gauges: [] }]
}

// The dashboards without the one under `name`
export function withoutDashboard(dashboards: Dashboard[], name: string): Dashboard[] {
  const left = dashboards.filter((dashboard) => dashboard.name !== name)
  return left.length > 0 ? left : untouched()
}

// The dashboards with a plot added to the one named `to`: in the place of the plot already there under its name,
// else after the others
export function withPanel(dashboards: Dashboard[], to: string, panel: Panel): Dashboard[] {
  const added = { ...panel, name: panel.name.trim() }
  return dashboards.map((dashboard) => {
    if (dashboard.name !== to) return dashboard
    const taken = dashboard.panels.some((other) => other.name === added.name)
    return { ...dashboard, panels: taken ? dashboard.panels.map((other) => (other.name === added.name ? added : other)) : [...dashboard.panels, added] }
  })
}

// The dashboards with the plot under `name` taken off the one named `from`
export function withoutPanel(dashboards: Dashboard[], from: string, name: string): Dashboard[] {
  return dashboards.map((dashboard) => (dashboard.name === from ? { ...dashboard, panels: dashboard.panels.filter((panel) => panel.name !== name) } : dashboard))
}

// The dashboards with a gauge added to the one named `to` for each of the streams that has none there yet
export function withGauges(dashboards: Dashboard[], to: string, points: string[]): Dashboard[] {
  return dashboards.map((dashboard) => {
    if (dashboard.name !== to) return dashboard
    // new Set(points) drops a point that is given twice
    const added = [...new Set(points)].filter((point) => !dashboard.gauges.some((gauge) => gauge.point === point))
    return { ...dashboard, gauges: [...dashboard.gauges, ...added.map((point) => ({ point }))] }
  })
}

// The dashboards with the gauge of a stream taken off the one named `from`
export function withoutGauge(dashboards: Dashboard[], from: string, point: string): Dashboard[] {
  return dashboards.map((dashboard) => (dashboard.name === from ? { ...dashboard, gauges: dashboard.gauges.filter((gauge) => gauge.point !== point) } : dashboard))
}

// The dashboards with the limits of the gauge of a stream on the one named `on` set to these: an end that is not
// in them is not set any more
export function withLimits(dashboards: Dashboard[], on: string, point: string, { low, high }: Limits): Dashboard[] {
  // an end that is not set is left out, rather than kept as undefined
  const limited: KeptGauge = { point, ...(low === undefined ? {} : { low }), ...(high === undefined ? {} : { high }) }
  return dashboards.map((dashboard) => (dashboard.name === on ? { ...dashboard, gauges: dashboard.gauges.map((gauge) => (gauge.point === point ? limited : gauge)) } : dashboard))
}

// Whether a value read from the browser is a plot. What is stored can be from an older version of the page, or
// edited by hand, so nothing about its shape is taken for granted (`unknown` makes TypeScript insist on the checks).
function isPanel(value: unknown): value is Panel {
  if (typeof value !== 'object' || value === null) return false
  const { name, points, choice } = value as { name?: unknown; points?: unknown; choice?: unknown }
  if (typeof name !== 'string' || !Array.isArray(points) || !points.every((point) => typeof point === 'string')) return false
  if (typeof choice !== 'object' || choice === null) return false
  const { range, from, to } = choice as { range?: unknown; from?: unknown; to?: unknown }
  return RANGES.includes(range as SeriesRange) || (typeof from === 'string' && typeof to === 'string')
}

// Whether a value read from the browser is a gauge: a point, with limits that are numbers where there are any
function isGauge(value: unknown): value is KeptGauge {
  if (typeof value !== 'object' || value === null) return false
  const { point, low, high } = value as { point?: unknown; low?: unknown; high?: unknown }
  const limit = (end: unknown) => end === undefined || (typeof end === 'number' && Number.isFinite(end))
  return typeof point === 'string' && limit(low) && limit(high)
}

// A value read from the browser as a dashboard, without what is not a plot or a gauge; null when it is not a dashboard
function asDashboard(value: unknown): Dashboard | null {
  if (typeof value !== 'object' || value === null) return null
  const { name, panels, gauges } = value as { name?: unknown; panels?: unknown; gauges?: unknown }
  if (typeof name !== 'string' || !Array.isArray(panels)) return null
  const plots = panels.filter(isPanel)
  // For a while a plot could be switched to show as gauges, which was kept as view: 'gauges' on it. Such a plot
  // becomes a gauge per stream of it.
  const asGauges = (panel: Panel) => (panel as { view?: unknown }).view === 'gauges'
  const kept = [...(Array.isArray(gauges) ? gauges.filter(isGauge) : []), ...plots.filter(asGauges).flatMap((panel) => panel.points.map((point) => ({ point })))]
  return {
    name,
    // a plot is read as its three parts alone, so that nothing else that was stored with it is carried along
    panels: plots.filter((panel) => !asGauges(panel)).map(({ name: plot, points, choice }) => ({ name: plot, points, choice })),
    // one gauge per stream: the first one kept counts
    gauges: kept.filter((gauge, at) => kept.findIndex((other) => other.point === gauge.point) === at),
  }
}

// The dashboards kept in this browser; one empty dashboard when there are none or they cannot be read
export function loadDashboards(): Dashboard[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(stored)) return untouched()
    const dashboards = stored.map(asDashboard).filter((dashboard) => dashboard !== null)
    // the first version of the page had one dashboard and kept its plots as they are: they go on the first one
    const loose = stored.filter(isPanel)
    if (loose.length > 0) return [{ name: FIRST, panels: loose, gauges: [] }, ...dashboards]
    return dashboards.length > 0 ? dashboards : untouched()
  } catch {
    return untouched() // not JSON, or a browser that keeps nothing (private mode)
  }
}

// Keeps the dashboards in this browser for the next visit
export function storeDashboards(dashboards: Dashboard[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(dashboards))
  } catch {
    // a browser that keeps nothing: the dashboards stay until the page is closed
  }
}
