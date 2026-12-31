import { useId, useState } from 'react'
import type { Site } from './api/types'
import { setClock } from './clock'
import DashboardView from './components/dashboard/DashboardView'
import { type Dashboard, loadDashboards, storeDashboards, withDashboard, withGauges, withLimits, withoutDashboard, withoutGauge, withoutPanel, withPanel } from './components/dashboard/dashboards'
import DocumentationView from './components/docs/DocumentationView'
import DriversWindow from './components/drivers/DriversWindow'
import type { PlotSaving } from './components/plot/PlotWindow'
import QueryWorkspace from './components/query/QueryWorkspace'
import SettingsPanel from './components/settings/SettingsPanel'
import MenuButton from './components/sidebar/MenuButton'
import { pageName, PLANT_VIEWS, type ViewId } from './components/sidebar/pages'
import Sidebar from './components/sidebar/Sidebar'
import StatusPanel from './components/status/StatusPanel'
import StreamsView from './components/streams/StreamsView'
import StreamsWindow from './components/streams/StreamsWindow'
import PlantPages from './components/trends/PlantPages'
import { usePolledJson } from './hooks/usePolledJson'
import './App.css'

function App() {
  const [selectedStreams, setSelectedStreams] = useState<string[]>([]) // points picked in the Streams window
  const [menuOpen, setMenuOpen] = useState(true) // the sidebar the three-line button shows and hides
  // What the backend knows about the plant. Its clock is set before anything below is drawn, since every time on the
  // page is written on it.
  const siteAnswer = usePolledJson<Site>('/api/site')
  const site = siteAnswer.state === 'ok' ? siteAnswer.data : null
  if (site) setClock(site.timezone, site.clock)
  // Which tab of the sidebar is selected. Until one is clicked: the page for operators where the backend was given a
  // site profile, which that page is made of (its overview, where the profile has one), and otherwise the GUI.
  const [chosenView, setView] = useState<ViewId | null>(null)
  const view = chosenView ?? (site && site.name !== '' ? (site.overview ? 'overview' : 'trends') : 'gui')
  // The pages about the plant are on the page from the first time one is opened, since they read weeks of history
  const plantPage = PLANT_VIEWS.some((one) => one === view)
  const [plantOpened, setPlantOpened] = useState(false)
  if (plantPage && !plantOpened) setPlantOpened(true)
  // Only a site profile says what belongs on an overview, what an alarm is, what can be in use, which filters there
  // are, and where the lab results are. It also names the page of the filters.
  const without: ViewId[] = [...(site?.overview ? [] : ['overview' as const]), ...(site?.events ? [] : ['alarms' as const]), ...(site?.configuration ? [] : ['configuration' as const]), ...(site?.filters ? [] : ['runs' as const]), ...(site?.lab ? [] : ['lab' as const])]
  const names = { runs: site?.filters ?? undefined }
  const menuId = useId() // a page-unique id, so the menu button can say which element it opens
  // The dashboards of the Dashboard page, each with its plots. They live here because two pages use them: the
  // Streams page adds a plot to one and the Dashboard page shows them. useState(loadDashboards) reads them from
  // the browser once, when the app opens; keep() shows a change and stores it for the next visit.
  const [dashboards, setDashboards] = useState<Dashboard[]>(loadDashboards)
  const keep = (next: Dashboard[]) => {
    setDashboards(next)
    storeDashboards(next)
  }
  // The dashboard that is open on the Dashboard page, which is also where the Streams page adds a plot unless told
  // otherwise: the one last clicked or made or, before that and once that one is deleted, the first.
  const [chosenDashboard, setChosenDashboard] = useState<string | null>(null)
  const openDashboard = (dashboards.find((dashboard) => dashboard.name === chosenDashboard) ?? dashboards[0]).name
  // What a plot needs to be kept on a dashboard, from the Streams page
  const savePlot: PlotSaving = {
    dashboards: dashboards.map((dashboard) => dashboard.name),
    open: openDashboard,
    onSave: (dashboard, name, points, choice) => keep(withPanel(dashboards, dashboard, { name, points, choice })),
    onGauges: (dashboard, points) => keep(withGauges(dashboards, dashboard, points)),
  }

  return (
    // <> ... </> groups elements without adding an extra tag to the page
    <>
      {/* the menu button and title on the left and the status and settings buttons on the right (see .app-header in App.css) */}
      <header className="app-header">
        <div className="app-title">
          <MenuButton controls={menuId} open={menuOpen} onToggle={() => setMenuOpen(!menuOpen)} />
          <h1>{pageName(view, names)}</h1> {/* h1 is the page's main heading: the name of the selected tab */}
          {site && site.name !== '' && <span className="app-site">{site.name}</span>}
        </div>
        <div className="app-header-buttons">
          <StatusPanel />
          <SettingsPanel />
        </div>
      </header>
      <div className="app-body">
        <Sidebar id={menuId} open={menuOpen} view={view} without={without} names={names} onSelect={setView} />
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
          {/* Plant overview, Plant trends, Alarms, Configuration, the filter runs and Lab check: panels that share a stretch of time */}
          {plantOpened && site ? (
            <PlantPages site={site} view={view} onView={setView} />
          ) : (
            <div role="tabpanel" id="panel-trends" aria-labelledby="tab-trends" hidden={!plantPage}>
              <p className="muted">Waiting for the backend…</p>
            </div>
          )}
          <div role="tabpanel" id="panel-streams" aria-labelledby="tab-streams" hidden={view !== 'streams'}>
            <StreamsView savePlot={savePlot} />
          </div>
          <div role="tabpanel" id="panel-dashboard" aria-labelledby="tab-dashboard" hidden={view !== 'dashboard'}>
            {/* unlike the other pages, the dashboard is only on the page while its tab is selected: each of its
                plots reads its streams' history from the backend, which is not needed until someone looks */}
            {view === 'dashboard' && (
              <DashboardView
                dashboards={dashboards}
                open={openDashboard}
                onOpen={setChosenDashboard}
                onCreate={(name) => {
                  keep(withDashboard(dashboards, name))
                  setChosenDashboard(name)
                }}
                onDelete={(name) => keep(withoutDashboard(dashboards, name))}
                onRemove={(plot) => keep(withoutPanel(dashboards, openDashboard, plot))}
                onRemoveGauge={(point) => keep(withoutGauge(dashboards, openDashboard, point))}
                onLimits={(point, limits) => keep(withLimits(dashboards, openDashboard, point, limits))}
              />
            )}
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
