import { useState } from 'react'
import type { StreamsResponse } from '../../api/types'
import { usePolledJson } from '../../hooks/usePolledJson'
import PolledBody from '../layout/PolledBody'
import Window from '../layout/Window'
import { WINDOW_COLUMNS } from './columns'
import { matchesFilter } from './filter'
import StreamsTable from './StreamsTable'

type StreamsWindowProps = {
  selected: string[] // the points of the streams picked so far
  onSelect: (points: string[]) => void
}

// Every stream Acquirium records, with its newest reading, refreshed every few seconds. Clicking a stream picks
// it (a bar marks its row) so the query results show it; Ctrl-click (Cmd-click) picks several.
function StreamsWindow({ selected, onSelect }: StreamsWindowProps) {
  const result = usePolledJson<StreamsResponse>('/api/streams')
  const [filter, setFilter] = useState('') // what's typed in the filter box

  return (
    <Window title="Streams" area="streams" source={result.state === 'ok' ? result.data.source : undefined}>
      <PolledBody result={result}>
        {({ streams }) => {
          const shown = streams.filter((stream) => matchesFilter(stream, filter))
          return (
            <>
              <div className="window-toolbar">
                <input
                  type="search"
                  placeholder="Filter streams"
                  aria-label="Filter streams"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                />
                <span>{shown.length} of {streams.length} streams</span>
              </div>
              <StreamsTable
                columns={WINDOW_COLUMNS}
                streams={shown}
                selected={selected}
                onSelect={onSelect}
                empty={streams.length === 0 ? 'No streams.' : 'No streams match the filter.'}
              />
            </>
          )
        }}
      </PolledBody>
    </Window>
  )
}

export default StreamsWindow
