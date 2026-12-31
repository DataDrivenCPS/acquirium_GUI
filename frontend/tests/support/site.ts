// A small plant with a site profile, for the tests of the Plant trends page
import type { EventsResponse, LabCheckResponse, LabCheckRow, PlantEvent, Site, Stream } from '../../src/api/types'
import { CPU } from './fixtures'

export const SITE: Site = {
  name: 'Test plant',
  timezone: 'UTC',
  clock: 'SCADA clock',
  locations: [{ id: 'influent', label: 'Influent' }, { id: 'baf', label: 'BAF' }, { id: 'nowhere', label: 'Empty place' }],
  parameters: [
    { id: 'toc', label: 'TOC', group: 'Water quality', detail: false },
    { id: 'flow', label: 'Flow', group: 'Flow and pressure', detail: false },
    { id: 'valves', label: 'Valves', group: 'Equipment', detail: true },
  ],
  views: [
    { label: 'TOC', pick: [{ parameter: 'toc', locations: ['influent'] }], from: null, to: null },
    { label: 'The bad day', pick: [{ parameter: 'flow', locations: [] }], from: '2026-09-03T00:00', to: '2026-09-04T00:00' },
  ],
  opening: { from: '2026-09-01T00:00', to: '2026-09-02T00:00' },
  events: true,
  lab: true,
  overview: false, // the tests of the overview turn it on
  filters: null, // and those of the filter runs
  configuration: false, // and of the configuration
}

export const plantStream = (point: string, label: string, location: string, parameter: string, fields: Partial<Stream> = {}): Stream => ({
  ...CPU, point, label, location, parameter, number: null, lab: false, hidden: false, unit_name: 'ppm', signal: point, ...fields,
})

export const INF_TOC = plantStream('INF-TOC', 'Influent TOC', 'influent', 'toc')
export const INF_TOC_LAB = plantStream('lab-toc', 'Influent TOC (lab)', 'influent', 'toc', { lab: true, signal: null })
export const BAF_TOC_LAB = plantStream('lab-baf', 'BAF TOC (lab)', 'baf', 'toc', { lab: true, signal: null })
export const BAF_1 = plantStream('BAF-1', 'BAF 1 flow', 'baf', 'flow', { number: 1 })
export const BAF_2 = plantStream('BAF-2', 'BAF 2 flow', 'baf', 'flow', { number: 2 })
export const VALVE = plantStream('V', 'BAF 1 air valve', 'baf', 'valves', { number: 1 })
export const HIDDEN = plantStream('SET', 'BAF setpoint', 'baf', 'flow', { hidden: true })
export const PLANT = [BAF_2, BAF_1, INF_TOC_LAB, INF_TOC, BAF_TOC_LAB, VALVE, HIDDEN]

export const OUTAGE: PlantEvent = {
  id: 'battery@1',
  rule: 'battery',
  label: 'Running on battery',
  severity: 'alarm',
  start: '2026-09-01T10:00:00+00:00',
  end: '2026-09-01T10:30:00+00:00',
  detail: 'Power: BATTERY',
  why: 'Mains power was lost.',
  related: [],
  notes: [{ time: '2026-09-01T12:00:00+00:00', text: 'power was out this morning', match: true }],
}
export const EVENTS: EventsResponse = { events: [OUTAGE], notes: [{ time: '2026-09-01T12:00:00+00:00', text: 'power was out this morning' }] }

export const labRow = (fields: Partial<LabCheckRow>): LabCheckRow => ({
  location: 'influent', parameter: 'toc', lab_point: 'lab-toc', lab_label: 'Influent TOC (lab)', sensor_point: 'INF-TOC', sensor_label: 'Influent TOC',
  time: '2026-09-01T08:00:00+00:00', lab: 10, below: false, sensor: 8, off_percent: -20, verdict: 'off', ...fields,
})
export const CHECK: LabCheckResponse = {
  tolerance_percent: 4,
  window_minutes: 30,
  rows: [labRow({}), labRow({ time: '2026-09-01T09:00:00+00:00', off_percent: -3, verdict: 'ok' }), labRow({ time: '2026-09-01T10:00:00+00:00', sensor: 8, off_percent: null, verdict: 'held' })],
}
