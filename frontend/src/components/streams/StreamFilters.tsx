import { useId, useState } from 'react'
import Window from '../layout/Window'
import type { Facet, FacetOption, Picks } from './facets'
import { type Filters, type SavedFilters, sameFilters } from './savedFilters'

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

type SavedGroupProps = {
  saved: SavedFilters[] // the filters kept under a name
  current: Filters // the filters in force now
  canSave: boolean // whether anything filters now, so there is something to save
  onApply: (filters: Filters) => void // a saved button was clicked
  onSave: (name: string) => void // save the filters in force under this name
  onDelete: (name: string) => void
}

// The saved filters: a button per name that brings its filters back (filled in while they are the ones in force),
// each with a small button to delete it, and a box to save the filters in force under a name. Nothing is shown
// while there is nothing saved and nothing to save.
function SavedGroup({ saved, current, canSave, onApply, onSave, onDelete }: SavedGroupProps) {
  const titleId = useId()
  const [name, setName] = useState('') // what is typed in the name box
  if (saved.length === 0 && !canSave) return null
  return (
    <div role="group" aria-labelledby={titleId} className="facet">
      <h3 id={titleId}>Saved</h3>
      <div className="facet-options">
        {saved.map((entry) => (
          <span key={entry.name} className="saved-filter">
            <button type="button" className="facet-toggle" aria-pressed={sameFilters(entry.filters, current)} onClick={() => onApply(entry.filters)}>
              {entry.name}
            </button>
            <button type="button" className="saved-delete" aria-label={`Delete ${entry.name}`} title={`Delete ${entry.name}`} onClick={() => onDelete(entry.name)}>
              ×
            </button>
          </span>
        ))}
      </div>
      {canSave && (
        // a form, so that Enter in the box saves like the button does
        <form
          className="saved-form"
          onSubmit={(event) => {
            event.preventDefault() // the browser would reload the page
            onSave(name)
            setName('')
          }}
        >
          <input type="text" placeholder="Name these filters" aria-label="Name for these filters" value={name} onChange={(event) => setName(event.target.value)} />
          <button type="submit" disabled={name.trim() === ''}>
            Save
          </button>
        </form>
      )}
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
  saved: SavedGroupProps // the saved filters and what to do with them, shown above the facets
}

// The filter column of the Streams page: a search bar, and under it the saved filters and a group of toggle buttons
// per facet. It only shows and reports the choices; StreamsView keeps them and works out the list and the counts.
function StreamFilters({ search, onSearch, facets, picks, onToggle, onClear, filtering, saved }: StreamFiltersProps) {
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
      <SavedGroup {...saved} />
      {facets.map(({ facet, options }) => (
        <FacetGroup key={facet.key} facet={facet} options={options} picked={picks[facet.key] ?? []} onToggle={(value) => onToggle(facet.key, value)} />
      ))}
    </Window>
  )
}

export default StreamFilters
