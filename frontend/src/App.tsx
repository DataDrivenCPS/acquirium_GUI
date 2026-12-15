import { useId, useState } from 'react'
import DocumentationView from './components/docs/DocumentationView'
import DriversWindow from './components/drivers/DriversWindow'
import QueryWorkspace from './components/query/QueryWorkspace'
import SettingsPanel from './components/settings/SettingsPanel'
import MenuButton from './components/sidebar/MenuButton'
import Sidebar, { VIEWS, type ViewId } from './components/sidebar/Sidebar'
import StatusPanel from './components/status/StatusPanel'
import StreamsView from './components/streams/StreamsView'
import StreamsWindow from './components/streams/StreamsWindow'
import './App.css'

function App() {
  const [selectedStreams, setSelectedStreams] = useState<string[]>([]) // points picked in the Streams window
  const [menuOpen, setMenuOpen] = useState(true) // the sidebar the three-line button shows and hides
  const [view, setView] = useState<ViewId>('gui') // which tab of the sidebar is selected
  const menuId = useId() // a page-unique id, so the menu button can say which element it opens

  return (
    // <> ... </> groups elements without adding an extra tag to the page
    <>
      {/* the menu button and title on the left and the status and settings buttons on the right (see .app-header in App.css) */}
      <header className="app-header">
        <div className="app-title">
          <MenuButton controls={menuId} open={menuOpen} onToggle={() => setMenuOpen(!menuOpen)} />
          <h1>{VIEWS.find((tab) => tab.id === view)?.label}</h1> {/* h1 is the page's main heading: the name of the selected tab */}
        </div>
        <div className="app-header-buttons">
          <StatusPanel />
          <SettingsPanel />
        </div>
      </header>
      <div className="app-body">
        <Sidebar id={menuId} open={menuOpen} view={view} onSelect={setView} />
        <main className="app-main">
          {/* each tab's panel is hidden, not removed, when its tab is not selected, so a query being built is
              still there when the user comes back from the documentation */}
          <div role="tabpanel" id="panel-gui" aria-labelledby="tab-gui" hidden={view !== 'gui'}>
            {/* each window places itself in a named cell of this grid (grid-template-areas in App.css).
                They're listed in the same order as on screen, so the Tab key moves through them top to bottom. */}
            <div className="operator-grid">
              <StreamsWindow selected={selectedStreams} onSelect={setSelectedStreams} />
              <QueryWorkspace streams={selectedStreams} />
              <DriversWindow />
            </div>
          </div>
          <div role="tabpanel" id="panel-streams" aria-labelledby="tab-streams" hidden={view !== 'streams'}>
            <StreamsView />
          </div>
          <div role="tabpanel" id="panel-docs" aria-labelledby="tab-docs" hidden={view !== 'docs'}>
            <DocumentationView />
          </div>
        </main>
      </div>
    </>
  )
}

export default App
