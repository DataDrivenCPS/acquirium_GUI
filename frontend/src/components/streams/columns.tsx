import type { Stream } from '../../api/types'
import { clockName } from '../../clock'
import { formatTime, formatValue, localName, NONE, processName, unitOf } from '../../format'
import type { Column } from '../layout/DataTable'
import { measureName, measureOf } from './measures'

// The columns of the two tables of streams (see StreamsTable). Most cells show a short name in place of a long
// identifier; the title attribute shows the identifier when the pointer rests on the name. A name of several
// words has the class stream-name, which lets it wrap on the Streams page (see StreamsView.css).

// What a stream is and its newest reading: both tables have these
const LABEL: Column<Stream> = { header: 'Label', cell: (s) => <span className="stream-name" title={s.point}>{s.label ?? NONE}</span> } // ?? uses the right side when the left is null
const VALUE: Column<Stream> = { header: 'Latest value', cell: (s) => formatValue(s.latest_value), numeric: true }
const UNIT: Column<Stream> = { header: 'Unit', cell: (s) => <abbr title={s.unit ?? undefined}>{unitOf(s) || NONE}</abbr> }
// a function, because the name of the clock is only known once the site profile has arrived
const time = (): Column<Stream> => ({ header: `Latest reading (${clockName()})`, cell: (s) => formatTime(s.latest_time) })
const KIND: Column<Stream> = { header: 'Quantity kind', cell: (s) => <abbr title={s.quantity_kind ?? undefined}>{localName(s.quantity_kind)}</abbr> }

// While the newest readings are still being read (valuesPending, see useStreams), a column of the reading shows
// an ellipsis in every row: the dash it would show otherwise says that a stream has no reading
const PENDING = <span title="Still being read">…</span>
const reading = (column: Column<Stream>, valuesPending: boolean): Column<Stream> => (valuesPending ? { ...column, cell: () => PENDING } : column)

// The Streams window of the GUI page: after the reading, where the data comes from and the stream's identifier
export function windowColumns(valuesPending: boolean): Column<Stream>[] {
  return [
    LABEL,
    reading(VALUE, valuesPending),
    UNIT,
    reading(time(), valuesPending),
    KIND,
    { header: 'Source', cell: (s) => s.data_source ?? NONE },
    { header: 'Property', cell: (s) => <code>{s.point}</code> },
  ]
}

// What a stream measures, as a button named after its Measures group (TOC, Pressure). `onShow` is told the stream
// when the button is clicked. The button sits in a row that is itself clickable, so it keeps its click and its
// key presses to itself (stopPropagation): otherwise the row would take them as a click on the row.
function measures(onShow: (stream: Stream) => void): Column<Stream> {
  return {
    header: 'Measures',
    cell: (s) => {
      const measure = measureOf(s)
      if (measure === null) return NONE
      const name = measureName(measure)
      return (
        <button
          type="button"
          className="facet-toggle"
          title={`List every ${name} stream in the order the water passes them, with this one marked (${measure})`}
          onClick={(event) => {
            event.stopPropagation()
            onShow(s)
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {name}
        </button>
      )
    },
  }
}

// The Streams page: before the reading, where the stream sits in the plant: the equipment it is on and the
// processes that equipment is part of or comes after. A raw channel, which the plant model does not describe, has
// neither. After the reading, what the stream measures (see measures above), where the GUI page shows the quantity kind.
export function pageColumns(onShowMeasure: (stream: Stream) => void, valuesPending: boolean): Column<Stream>[] {
  return [
    LABEL,
    // equipment with no label of its own goes by the name in its identifier
    { header: 'Equipment', cell: (s) => (s.host === null ? NONE : <span className="stream-name" title={s.host}>{s.host_label ?? localName(s.host)}</span>) },
    {
      header: 'Process',
      cell: (s) => (s.processes.length === 0 ? NONE : <abbr title={s.processes.join(', ')}>{s.processes.map(processName).join(', ')}</abbr>),
    },
    reading(VALUE, valuesPending),
    UNIT,
    measures(onShowMeasure),
    reading(time(), valuesPending),
  ]
}
