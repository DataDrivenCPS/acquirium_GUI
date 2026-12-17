import { useState } from 'react'
import type { Stream } from '../../api/types'
import PolledBody from '../layout/PolledBody'
import Window from '../layout/Window'
import PlotWindow, { type PlotSaving } from '../plot/PlotWindow'
import { pageColumns } from './columns'
import { FACETS, facetOptions, matchesPicks, togglePick, type Picks } from './facets'
import { matchesFilter } from './filter'
import { measureOf } from './measures'
import { alongTheFlow, type Order } from './order'
import { type Filters, loadSaved, type SavedFilters, storeSaved, withoutSaved, withSaved } from './savedFilters'
import StreamFilters from './StreamFilters'
import StreamsTable from './StreamsTable'
import { useStreams } from './useStreams'
import './StreamsView.css'

// The Streams page (the page's heading is the tab's name, in App.tsx): a column of filters beside the list of
// every stream, each with the equipment it is on and its processes, over a plot of the picked streams' readings.
// The search bar and the facets narrow the list together: a stream is listed when it has every searched word and,
// in each facet with picked buttons, one of the picked values.
// The list is the same one the GUI page's Streams window uses (useStreams, which shares the requests and lists the
// streams before their newest values are in), but the filters and the picked rows here are this page's own:
// picking a stream does not touch the GUI page's query results.
type StreamsViewProps = {
  savePlot?: PlotSaving // given, the Plot window offers to keep its plot on a dashboard (of the Dashboard page)
}

function StreamsView({ savePlot }: StreamsViewProps) {
  const { result, valuesPending } = useStreams()
  const [selected, setSelected] = useState<string[]>([]) // points of the rows picked on this page
  const [search, setSearch] = useState('') // what is typed in the search bar
  const [picks, setPicks] = useState<Picks>({}) // the toggle buttons that are on, by facet
  const [chosenOrder, setChosenOrder] = useState<Order | null>(null) // what the Order box was set to; null while it was not touched

  // The filters saved under a name. useState(loadSaved) reads them from the browser once, when the page opens;
  // keep() shows a change and stores it for the next visit.
  const [saved, setSaved] = useState<SavedFilters[]>(loadSaved)
  const keep = (next: SavedFilters[]) => {
    setSaved(next)
    storeSaved(next)
  }
  const filters: Filters = { search, picks, order: chosenOrder }

  const streams = result.state === 'ok' ? result.data.streams : []
  const searched = streams.filter((stream) => matchesFilter(stream, search))
  const shown = searched.filter((stream) => matchesPicks(stream, picks))
  // One picked Measures group is one quantity at several places of the plant (every TOC sensor, say), which reads
  // best in the order the water passes them; anything else is listed by name, the order the backend sends.
  const order = chosenOrder ?? (picks.measure?.length === 1 ? 'flow' : 'name')
  const listed = order === 'flow' ? alongTheFlow(shown) : shown
  const facets = FACETS.map((facet) => {
    const picked = picks[facet.key] ?? []
    // a button's count is what picking it would show, so its own facet's picks are left out of the count
    const candidates = searched.filter((stream) => matchesPicks(stream, picks, facet.key))
    return { facet, options: facetOptions(facet, streams, candidates, picked), picked }
  })
    // a facet in which every stream has the same value (no stream names a source, say) offers nothing to choose
    .filter(({ options, picked }) => options.length > 1 || picked.length > 0)
  // The Measures button of a row: lists that stream's group alone, along the flow, with the stream marked, so the
  // same quantity before it and after it is in the rows above and below
  const showMeasure = (stream: Stream) => {
    const measure = measureOf(stream)
    if (measure === null) return
    setSearch('')
    setPicks({ measure: [measure] })
    setChosenOrder(null) // one group picked: the page orders along the flow by itself
    setSelected([stream.point])
  }
  const filtering = search !== '' || Object.values(picks).some((values) => values.length > 0)
  // The plot has a chart per picked stream, in the order of the list. A picked stream that the filters have since
  // taken out of the list is still plotted: narrowing the list is how the next stream to compare is found.
  const picked = streams.filter((stream) => selected.includes(stream.point))
  const plotted = order === 'flow' ? alongTheFlow(picked) : picked

  return (
    <div className="streams-view">
      <StreamFilters
        search={search}
        onSearch={setSearch}
        facets={facets}
        picks={picks}
        onToggle={(key, value) => setPicks(togglePick(picks, key, value))}
        onClear={() => {
          setSearch('')
          setPicks({})
          setChosenOrder(null)
        }}
        filtering={filtering}
        saved={{
          saved,
          current: filters,
          canSave: filtering,
          onApply: (chosen) => {
            setSearch(chosen.search)
            setPicks(chosen.picks)
            setChosenOrder(chosen.order)
          },
          onSave: (name) => keep(withSaved(saved, name, filters)),
          onDelete: (name) => keep(withoutSaved(saved, name)),
        }}
      />
      {/* the list over the plot, in the column beside the filters */}
      <div className="streams-main">
        <Window title="Streams" area="streams" source={result.state === 'ok' ? result.data.source : undefined}>
          <PolledBody result={result}>
            {() => (
              <>
                <div className="window-toolbar">
                  <span>{shown.length} of {streams.length} streams</span>
                  {valuesPending && <span className="muted">Reading the newest values…</span>}
                  {/* a label around its control names it, so no id is needed to tie the two together */}
                  <label className="stream-order">
                    Order
                    <select value={order} onChange={(event) => setChosenOrder(event.target.value as Order)}>
                      <option value="name">By name</option>
                      <option value="flow">Along the flow</option>
                    </select>
                  </label>
                </div>
                <StreamsTable
                  columns={pageColumns(showMeasure, valuesPending)}
                  streams={listed}
                  selected={selected}
                  onSelect={setSelected}
                  empty={streams.length === 0 ? 'No streams.' : 'No streams match the filters.'}
                />
              </>
            )}
          </PolledBody>
        </Window>
        <PlotWindow streams={plotted} onRemove={(point) => setSelected(selected.filter((other) => other !== point))} saving={savePlot} />
      </div>
    </div>
  )
}

export default StreamsView
