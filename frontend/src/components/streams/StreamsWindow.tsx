import { useState } from 'react'
import PolledBody from '../layout/PolledBody'
import Window from '../layout/Window'
import { windowColumns } from './columns'
import { matchesFilter } from './filter'
import StreamsTable from './StreamsTable'
import { useStreams } from './useStreams'

type StreamsWindowProps = {
  selected: string[] // the points of the streams picked so far
  onSelect: (points: string[]) => void
}

// Every stream Acquirium records, with its newest reading, refreshed at the Refresh Rate setting. The list shows
// before the readings are in (see useStreams). Clicking a stream picks it (a bar marks its row) so the query
// results show it; Ctrl-click (Cmd-click) picks several.
function StreamsWindow({ selected, onSelect }: StreamsWindowProps) {
  const { result, valuesPending } = useStreams()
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
                {valuesPending && <span className="muted">Reading the newest values…</span>}
              </div>
              <StreamsTable
                columns={windowColumns(valuesPending)}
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
