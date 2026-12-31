import { pageName, type PageNames, type ViewId, VIEWS } from './pages'
import './Sidebar.css'

type SidebarProps = {
  id: string // so the menu button can say which element it opens
  open: boolean
  view: ViewId
  without?: ViewId[] // tabs to leave out: pages there is nothing for
  names?: PageNames
  onSelect: (view: ViewId) => void
}

// The menu that the three-line button in the page's top-left corner shows and hides. Its tabs switch between the
// operator windows, the pages about the plant, the Streams page, the Dashboard and the documentation. The tab panels are in App.tsx; each tab says which
// one it controls.
// Hidden, not removed, like the windows' contents, so nothing is lost when it closes.
function Sidebar({ id, open, view, without = [], names, onSelect }: SidebarProps) {
  return (
    <nav id={id} className="sidebar" aria-label="Main menu" hidden={!open}>
      <div role="tablist" aria-orientation="vertical" aria-label="Pages">
        {VIEWS.filter((tab) => !without.includes(tab.id)).map(({ id: tab }) => (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`tab-${tab}`}
            aria-selected={view === tab}
            aria-controls={`panel-${tab}`}
            className="sidebar-tab"
            onClick={() => onSelect(tab)}
          >
            {pageName(tab, names)}
          </button>
        ))}
      </div>
    </nav>
  )
}

export default Sidebar
