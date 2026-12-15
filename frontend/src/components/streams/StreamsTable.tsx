import type { Stream } from '../../api/types'
import DataTable, { type Column } from '../layout/DataTable'

type StreamsTableProps = {
  columns: Column<Stream>[] // what to show of each stream (columns.tsx has the two sets)
  streams: Stream[] // the streams to list, already filtered
  selected: string[] // the points of the streams picked so far
  onSelect: (points: string[]) => void
  empty: string // shown instead of the table when there are no streams to list
}

// The selection after a click on `point`: a plain click picks just that stream; with Ctrl (or Cmd on a Mac) held, it is added to the picks, or taken out if it is already one
function clicked(selected: string[], point: string, additive: boolean): string[] {
  if (!additive) return [point]
  return selected.includes(point) ? selected.filter((other) => other !== point) : [...selected, point]
}

// The table of streams, one row each with its newest reading. Clicking a row picks its stream (a bar marks the
// row); Ctrl-click (Cmd-click) picks several. Used by the Streams window of the GUI page and by the Streams page,
// each with its own columns.
function StreamsTable({ columns, streams, selected, onSelect, empty }: StreamsTableProps) {
  return (
    <DataTable
      columns={columns}
      rows={streams}
      rowKey={(s) => s.point}
      selected={(s) => selected.includes(s.point)}
      onRowClick={(s, event) => onSelect(clicked(selected, s.point, event.ctrlKey || event.metaKey))}
      empty={empty}
    />
  )
}

export default StreamsTable
