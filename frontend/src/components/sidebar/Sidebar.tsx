import './Sidebar.css'

// The pages of the app, one tab each in the sidebar
export const VIEWS = [
  { id: 'gui', label: 'Acquirium GUI' },
  { id: 'overview', label: 'Plant overview' },
  { id: 'trends', label: 'Plant trends' },
  { id: 'alarms', label: 'Alarms' },
  { id: 'lab', label: 'Lab check' },
  { id: 'streams', label: 'Streams' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'docs', label: 'Documentation' },
] as const
export type ViewId = (typeof VIEWS)[number]['id']

type SidebarProps = {
  id: string // so the menu button can say which element it opens
  open: boolean
  view: ViewId
  without?: ViewId[] // tabs to leave out: pages there is nothing for
  onSelect: (view: ViewId) => void
}

// The menu that the three-line button in the page's top-left corner shows and hides. Its tabs switch between the
// operator windows, the pages about the plant, the Streams page, the Dashboard and the documentation. The tab panels are in App.tsx; each tab says which
// one it controls.
// Hidden, not removed, like the windows' contents, so nothing is lost when it closes.
function Sidebar({ id, open, view, without = [], onSelect }: SidebarProps) {
  return (
    <nav id={id} className="sidebar" aria-label="Main menu" hidden={!open}>
      <div role="tablist" aria-orientation="vertical" aria-label="Pages">
        {VIEWS.filter((tab) => !without.includes(tab.id)).map(({ id: tab, label }) => (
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
            {label}
          </button>
        ))}
      </div>
    </nav>
  )
}

export default Sidebar
