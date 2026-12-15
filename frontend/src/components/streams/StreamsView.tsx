import { useState } from 'react'
import type { StreamsResponse } from '../../api/types'
import { usePolledJson } from '../../hooks/usePolledJson'
import PolledBody from '../layout/PolledBody'
import Window from '../layout/Window'
import { PAGE_COLUMNS } from './columns'
import { FACETS, facetOptions, matchesPicks, togglePick, type Picks } from './facets'
import { matchesFilter } from './filter'
import StreamFilters from './StreamFilters'
import StreamsTable from './StreamsTable'
import './StreamsView.css'

// The Streams page (the page's heading is the tab's name, in App.tsx): a column of filters beside the list of
// every stream, each with the equipment it is on and its processes. The search bar and the facets narrow the list
// together: a stream is listed when it has every searched word and, in each facet with picked buttons, one of the
// picked values.
// The list is the same poll of the backend the GUI page's Streams window uses (usePolledJson shares it), but the
// filters and the picked rows here are this page's own: picking a stream does not touch the GUI page's query results.
function StreamsView() {
  const result = usePolledJson<StreamsResponse>('/api/streams')
  const [selected, setSelected] = useState<string[]>([]) // points of the rows picked on this page
  const [search, setSearch] = useState('') // what is typed in the search bar
  const [picks, setPicks] = useState<Picks>({}) // the toggle buttons that are on, by facet

  const streams = result.state === 'ok' ? result.data.streams : []
  const searched = streams.filter((stream) => matchesFilter(stream, search))
  const shown = searched.filter((stream) => matchesPicks(stream, picks))
  const facets = FACETS.map((facet) => {
    const picked = picks[facet.key] ?? []
    // a button's count is what picking it would show, so its own facet's picks are left out of the count
    const candidates = searched.filter((stream) => matchesPicks(stream, picks, facet.key))
    return { facet, options: facetOptions(facet, streams, candidates, picked), picked }
  })
    // a facet in which every stream has the same value (no stream names a source, say) offers nothing to choose
    .filter(({ options, picked }) => options.length > 1 || picked.length > 0)
  const filtering = search !== '' || Object.values(picks).some((values) => values.length > 0)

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
        }}
        filtering={filtering}
      />
      <Window title="Streams" area="streams" source={result.state === 'ok' ? result.data.source : undefined}>
        <PolledBody result={result}>
          {() => (
            <>
              <div className="window-toolbar">
                <span>{shown.length} of {streams.length} streams</span>
              </div>
              <StreamsTable
                columns={PAGE_COLUMNS}
                streams={shown}
                selected={selected}
                onSelect={setSelected}
                empty={streams.length === 0 ? 'No streams.' : 'No streams match the filters.'}
              />
            </>
          )}
        </PolledBody>
      </Window>
    </div>
  )
}

export default StreamsView
