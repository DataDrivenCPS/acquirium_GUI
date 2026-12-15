import { useId } from 'react'
import Window from '../layout/Window'
import type { Facet, FacetOption, Picks } from './facets'

type FacetGroupProps = {
  facet: Facet
  options: FacetOption[]
  picked: string[] // the values of this facet that are picked
  onToggle: (value: string) => void
}

// One facet: its title over a toggle button per value. aria-pressed says whether a button is picked (CSS fills
// it in). A button no stream would match is disabled, unless it is picked, so a pick can always be taken off.
function FacetGroup({ facet, options, picked, onToggle }: FacetGroupProps) {
  const titleId = useId() // a page-unique id, so the group can be named after its heading
  return (
    <div role="group" aria-labelledby={titleId} className="facet">
      <h3 id={titleId}>{facet.title}</h3>
      <div className="facet-options">
        {options.map(({ value, label, count }) => {
          const on = picked.includes(value)
          return (
            <button key={value} type="button" className="facet-toggle" aria-pressed={on} disabled={count === 0 && !on} onClick={() => onToggle(value)}>
              {label} <span className="facet-count">{count}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

type StreamFiltersProps = {
  search: string // what is typed in the search bar
  onSearch: (text: string) => void
  facets: { facet: Facet; options: FacetOption[] }[] // the facets to show, each with its buttons
  picks: Picks
  onToggle: (key: string, value: string) => void // a button of facet `key` was clicked
  onClear: () => void
  filtering: boolean // whether anything narrows the list now, so there is something to clear
}

// The filter column of the Streams page: a search bar, and under it a group of toggle buttons per facet. It only
// shows and reports the choices; StreamsView keeps them and works out the list and the counts.
function StreamFilters({ search, onSearch, facets, picks, onToggle, onClear, filtering }: StreamFiltersProps) {
  const clearButton = (
    <button type="button" onClick={onClear} disabled={!filtering}>
      Clear filters
    </button>
  )
  return (
    <Window title="Filters" area="filters" actions={clearButton}>
      <input
        type="search"
        className="stream-search"
        placeholder="Search streams"
        aria-label="Search streams"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
      />
      {facets.map(({ facet, options }) => (
        <FacetGroup key={facet.key} facet={facet} options={options} picked={picks[facet.key] ?? []} onToggle={(value) => onToggle(facet.key, value)} />
      ))}
    </Window>
  )
}

export default StreamFilters
