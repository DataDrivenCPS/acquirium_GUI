import { useCallback, useState } from 'react'
import type { ConfigurationResponse, EventsResponse, FilterRunsResponse, LabCheckResponse, PlantEvent, Site, SiteView, StreamsResponse } from '../../api/types'
import { useDebouncedPost } from '../../hooks/useDebouncedPost'
import { usePolledJson } from '../../hooks/usePolledJson'
import { toBoxTime, windowBetween } from '../plot/chart'
import type { PlantView } from '../sidebar/pages'
import AlarmsView from './AlarmsView'
import ConfigurationView from './ConfigurationView'
import LabView from './LabView'
import OverviewView from './OverviewView'
import RunsView from './RunsView'
import { sameSpan, type Span } from './period'
import { pointsOf } from './picker'
import { aroundEvent } from './span'
import TrendsView, { type Opening } from './TrendsView'
import './Trends.css'

const DAY = 86_400_000
const PLOTTED_BEFORE = 3 * DAY // how much is plotted of a signal of the overview, up to the moment that was shown

type PlantPagesProps = {
  site: Site
  view: string // the tab that is selected, one of these or another
  onView: (view: PlantView) => void // go to one of the pages
}

// The pages about the plant: Plant overview, Plant trends, Alarms, Configuration, the filter runs and Lab check, each
// the panel of its tab. All but the first look at the same stretch of time: another range on one page is the range of all. A zoom into the plot is only
// a closer look and changes no other page. The overview shows one moment. A signal, an event or a lab stream can be
// sent to the plot, and an event of the overview or over the plot to the Alarms page.
// What there is to pick, what counts as an event and which lab results exist all come from the backend's site
// profile (GET /api/site): nothing here is about one plant.
function PlantPages({ site, view, onView }: PlantPagesProps) {
  // only the list: these pages need no newest readings, which take the backend long to read
  const streams = usePolledJson<StreamsResponse>('/api/streams?readings=false')
  const [picked, setPicked] = useState<string[] | null>(null) // null until something was picked: the first view is shown
  const [span, setSpan] = useState<Span | null>(() => site.opening && windowBetween(site.opening.from, site.opening.to))
  const [opening, setOpening] = useState<Opening>({ number: 0, choice: site.opening ?? { range: 'week' } })
  const [event, setEvent] = useState<PlantEvent | null>(null) // the event chosen on the Alarms page
  const [change, setChange] = useState<string | null>(null) // the id of the change chosen on the Configuration page
  // These pages ask the backend from the first time they are opened
  const [opened, setOpened] = useState({ alarms: false, configuration: false, runs: false, lab: false })
  if ((view === 'alarms' || view === 'configuration' || view === 'runs' || view === 'lab') && !opened[view]) setOpened({ ...opened, [view]: true })
  const events = useDebouncedPost<EventsResponse>('/api/events', opened.alarms && site.events ? span : null)
  const configuration = useDebouncedPost<ConfigurationResponse>('/api/configuration', opened.configuration && site.configuration ? span : null)
  const runs = useDebouncedPost<FilterRunsResponse>('/api/filters/runs', opened.runs && site.filters ? span : null)
  const check = useDebouncedPost<LabCheckResponse>('/api/lab/check', opened.lab && site.lab ? span : null)

  const listed = streams.state === 'ok' ? streams.data.streams : []
  const points = picked ?? (site.views.length > 0 ? pointsOf(site.views[0], listed) : [])

  // Another range, from a page without a plot: the plot opens anew over it
  const range = (from: string, to: string, zoomedTo?: Opening['zoomedTo']) => {
    setSpan(windowBetween(from, to))
    setOpening({ number: opening.number + 1, choice: { from, to }, zoomedTo })
    if (!zoomedTo) setEvent(null) // the event may not be in the new range
  }
  const onSpan = useCallback((next: Span) => setSpan((now) => (sameSpan(now, next) ? now : next)), [])
  // The plot, with these streams over the range there is and, for an event, zoomed to it
  const plot = (chosen: string[], around?: [start: number, end: number]) => {
    setPicked(chosen)
    if (span) range(toBoxTime(Date.parse(span.start)), toBoxTime(Date.parse(span.end)), around && { from: toBoxTime(around[0]), to: toBoxTime(around[1]) })
    onView('trends')
  }
  const show = (chosen: SiteView) => {
    setPicked(pointsOf(chosen, listed))
    if (chosen.from !== null && chosen.to !== null) range(chosen.from, chosen.to)
  }

  // What the overview shows of a moment, looked at closer: its streams in the plot, or the days before it in the alarms
  const before = (at: number, length: number) => range(toBoxTime(at - length), toBoxTime(at + 60_000)) // the boxes hold whole minutes
  return (
    <>
      <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" hidden={view !== 'overview'}>
        {site.overview && (
          <OverviewView
            onPlot={(chosen, at) => {
              setPicked(chosen)
              before(at, PLOTTED_BEFORE)
              onView('trends')
            }}
            onEvents={(at, days, one) => {
              before(at, days * DAY)
              setEvent(one ?? null)
              onView('alarms')
            }}
          />
        )}
      </div>
      <div role="tabpanel" id="panel-trends" aria-labelledby="tab-trends" hidden={view !== 'trends'}>
        <TrendsView
          site={site}
          streams={streams}
          picked={points}
          onPick={setPicked}
          opening={opening}
          onView={show}
          onSpan={onSpan}
          onDetails={(one) => {
            if ('items' in one) setChange(one.id)
            else setEvent(one)
            onView('items' in one ? 'configuration' : 'alarms')
          }}
        />
      </div>
      <div role="tabpanel" id="panel-alarms" aria-labelledby="tab-alarms" hidden={view !== 'alarms'}>
        {opened.alarms && <AlarmsView span={span} onSpan={range} events={events} chosen={event} onChoose={setEvent} onPlot={(one, chosen) => plot(chosen, aroundEvent(one))} />}
      </div>
      <div role="tabpanel" id="panel-configuration" aria-labelledby="tab-configuration" hidden={view !== 'configuration'}>
        {opened.configuration && <ConfigurationView span={span} onSpan={range} configuration={configuration} chosen={change} onChoose={setChange} onPlot={plot} />}
      </div>
      <div role="tabpanel" id="panel-runs" aria-labelledby="tab-runs" hidden={view !== 'runs'}>
        {opened.runs && <RunsView span={span} onSpan={range} runs={runs} onPlot={plot} />}
      </div>
      <div role="tabpanel" id="panel-lab" aria-labelledby="tab-lab" hidden={view !== 'lab'}>
        {opened.lab && <LabView site={site} span={span} onSpan={range} check={check} onPlot={(chosen) => plot(chosen)} />}
      </div>
    </>
  )
}

export default PlantPages
