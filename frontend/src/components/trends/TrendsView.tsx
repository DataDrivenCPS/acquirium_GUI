import { useCallback, useState } from 'react'
import type { ConfigurationChange, ConfigurationResponse, EventsResponse, OperatorNote, PlantEvent, Site, SiteView, StreamsResponse } from '../../api/types'
import { useDebouncedPost } from '../../hooks/useDebouncedPost'
import type { PollResult } from '../../hooks/usePolledJson'
import PolledBody from '../layout/PolledBody'
import Window from '../layout/Window'
import type { Choice } from '../plot/chart'
import PlotWindow from '../plot/PlotWindow'
import EventPeek from './EventPeek'
import EventTrack from './EventTrack'
import ExportCsv from './ExportCsv'
import type { Span } from './period'
import { charted, MAX_PICKED } from './picker'
import PickerGrid from './PickerGrid'

// What the plot opens with: a stretch of time and, when one part of it is to be looked at, that part. The number tells
// one opening from the next, also when both show the same.
export type Opening = { number: number; choice: Choice; zoomedTo?: { from: string; to: string } }

type TrendsViewProps = {
  site: Site
  streams: PollResult<StreamsResponse>
  picked: string[] // the points of the plotted streams
  onPick: (points: string[]) => void
  opening: Opening
  onView: (view: SiteView) => void // a ready-made view was clicked
  onSpan: (span: Span) => void // told the stretch of time that is plotted, but not a zoom into it
  onDetails: (of: PlantEvent | ConfigurationChange) => void // show all about this event or change
}

// The Plant trends page, for people who know the plant and not its data model: a grid to pick streams by what they
// measure and where, and their plot over any stretch of time, with the lab results in it and, over it, what happened
// then. A click on something that happened says in a few words what it was.
function TrendsView({ site, streams: result, picked, onPick, opening, onView, onSpan, onDetails }: TrendsViewProps) {
  const [period, setPeriod] = useState<Span | null>(null) // the stretch of time shown, zoomed or not
  const [looked, setLooked] = useState<PlantEvent | OperatorNote | ConfigurationChange | null>(null) // what was clicked over the charts
  const onPeriod = useCallback(
    (start: string, end: string, zoomed: boolean) => {
      setPeriod({ start, end })
      if (!zoomed) onSpan({ start, end })
    },
    [onSpan],
  )
  const events = useDebouncedPost<EventsResponse>('/api/events', site.events ? period : null)
  const configuration = useDebouncedPost<ConfigurationResponse>('/api/configuration', site.configuration ? period : null)
  const found = events.state === 'ok' ? events.data : { events: [], notes: [] }
  const chosen = looked !== null && 'rule' in looked ? looked.id : null

  const streams = result.state === 'ok' ? result.data.streams : []
  const shown = charted(streams, picked, site)

  return (
    <div className="plant-page">
      <Window
        title="Pick what to plot"
        area="picker"
        source={result.state === 'ok' ? result.data.source : undefined}
        actions={
          <button type="button" disabled={picked.length === 0} onClick={() => onPick([])}>
            Clear
          </button>
        }
      >
        <PolledBody result={result}>
          {() => (
            <>
              {site.views.length > 0 && (
                <div className="facet-options trends-views" role="group" aria-label="Ready-made views">
                  {site.views.map((view) => (
                    <button key={view.label} type="button" className="facet-toggle" onClick={() => onView(view)}>
                      {view.label}
                    </button>
                  ))}
                </div>
              )}
              <PickerGrid site={site} streams={streams} picked={picked} onPick={(next) => next.length <= MAX_PICKED && onPick(next)} />
            </>
          )}
        </PolledBody>
      </Window>
      <PlotWindow
        key={opening.number}
        title="Trends"
        streams={shown}
        start={opening.choice}
        empty="Pick a parameter, a place, or a cell of the grid to plot it."
        onRemove={(point) => onPick(picked.filter((other) => other !== point))}
        detail={{
          onPeriod,
          zoomedTo: opening.zoomedTo,
          shades: found.events.map(({ id, start, end, severity }) => ({ id, start: Date.parse(start), end: Date.parse(end), severity, chosen: id === chosen })),
          buttons: (place) => <ExportCsv streams={shown} place={place} />,
          above: (place) => (
            <>
              <EventTrack
                place={place}
                events={found.events}
                notes={found.notes}
                changes={configuration.state === 'ok' ? configuration.data.changes : undefined}
                chosen={chosen}
                onChoose={(id) => setLooked(id === chosen ? null : (found.events.find((event) => event.id === id) ?? null))}
                onNote={setLooked}
                onChange={setLooked}
              />
              {looked && <EventPeek looked={looked} onZoom={place.zoom} onDetails={onDetails} onClose={() => setLooked(null)} />}
            </>
          ),
        }}
      />
    </div>
  )
}

export default TrendsView
