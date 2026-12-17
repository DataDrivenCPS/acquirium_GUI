import { useState } from 'react'
import PolledBody from '../layout/PolledBody'
import PlotWindow from '../plot/PlotWindow'
import { useStreams } from '../streams/useStreams'
import type { Dashboard } from './dashboards'
import GaugeWindow from './GaugeWindow'
import type { Limits } from './gauge'
import './Dashboard.css'

type DashboardViewProps = {
  dashboards: Dashboard[] // every dashboard, in order; there is always one
  open: string // the name of the one that is shown
  onOpen: (name: string) => void // a dashboard's button was clicked
  onCreate: (name: string) => void // make a dashboard under this name
  onDelete: (name: string) => void // delete the dashboard under this name, with what is on it
  onRemove: (plot: string) => void // take the plot under this name off the open dashboard
  onRemoveGauge: (point: string) => void // take the gauge of this stream off the open dashboard
  onLimits: (point: string, limits: Limits) => void // set the limits of the gauge of this stream on the open dashboard
}

const NO_STREAMS = 'None of the streams of this plot are in the list of streams any more.'

// "3 plots", "1 gauge": a number of things in words
const counted = (count: number, thing: string) => (count === 1 ? thing : `${count} ${thing}s`)

// The Dashboard page (the page's heading is the tab's name, in App.tsx). On top, a button per dashboard to switch
// between them, each with a small button to delete it, and a box to make a new one. Under it, what is on the open
// dashboard, all on the one screen: first its gauges, in one block (GaugeWindow: the newest reading of a stream on
// a dial), then its plots, each in a block of its own, side by side where two fit. Both were added from the Plot
// window of the Streams page, which asks whether its streams go on the dashboard as a plot or as gauges.
// A plot's block is that same Plot window, opened with the streams and the stretch of time the plot was kept with:
// its range can be changed and its charts zoomed into, which changes nothing about what is kept.
// Everything follows the readings: it is read again at the Refresh Rate setting.
// Plots and gauges are kept as the points of their streams. Names, units and newest readings come from the list
// of streams (useStreams, shared with the other pages), so a plot leaves out a stream that is no longer in the list.
// The page only shows and reports: App keeps the dashboards, since the Streams page adds to them.
function DashboardView({ dashboards, open, onOpen, onCreate, onDelete, onRemove, onRemoveGauge, onLimits }: DashboardViewProps) {
  const { result, valuesPending } = useStreams()
  const [name, setName] = useState('') // what is typed in the box that names a new dashboard
  const shown = dashboards.find((dashboard) => dashboard.name === open) ?? dashboards[0]
  const taken = dashboards.some((dashboard) => dashboard.name === name.trim())
  // An empty dashboard goes at once, another only after a yes (window.confirm is the browser's own question box)
  const remove = ({ name: deleted, panels, gauges }: Dashboard) => {
    const held = [panels.length > 0 ? counted(panels.length, 'plot') : '', gauges.length > 0 ? counted(gauges.length, 'gauge') : ''].filter((part) => part !== '')
    if (held.length === 0 || window.confirm(`Delete the dashboard "${deleted}" and its ${held.join(' and ').replace(/^1 /, '')}?`)) onDelete(deleted)
  }

  return (
    <>
      <div className="dashboard-bar">
        {/* the buttons look like the saved filters of the Streams page (.facet-toggle, .saved-filter in StreamsView.css) */}
        <div className="facet-options" role="group" aria-label="Dashboards">
          {dashboards.map((dashboard) => (
            <span key={dashboard.name} className="saved-filter">
              <button type="button" className="facet-toggle" aria-pressed={dashboard.name === shown.name} onClick={() => onOpen(dashboard.name)}>
                {dashboard.name} <span className="facet-count">{dashboard.panels.length + dashboard.gauges.length}</span>
              </button>
              <button type="button" className="saved-delete" aria-label={`Delete the dashboard ${dashboard.name}`} title={`Delete the dashboard ${dashboard.name}`} onClick={() => remove(dashboard)}>
                ×
              </button>
            </span>
          ))}
        </div>
        {/* a form, so that Enter in the box makes the dashboard like the button does */}
        <form
          className="saved-form"
          onSubmit={(event) => {
            event.preventDefault() // the browser would reload the page
            if (taken) return // Enter also submits a form whose button is off
            onCreate(name.trim())
            setName('')
          }}
        >
          <input type="text" placeholder="Name a new dashboard" aria-label="Name for a new dashboard" value={name} onChange={(event) => setName(event.target.value)} />
          <button type="submit" disabled={name.trim() === '' || taken} title={taken ? 'There is a dashboard of that name already' : undefined}>
            New dashboard
          </button>
        </form>
      </div>
      {shown.panels.length === 0 && shown.gauges.length === 0 ? (
        <p className="muted">Nothing on this dashboard yet. Plot some streams on the Streams page, then add them from the title bar of the plot: as a plot, or as gauges.</p>
      ) : (
        <PolledBody result={result}>
          {({ streams }) => (
            <div className="dashboard-screen">
              {shown.gauges.length > 0 && <GaugeWindow gauges={shown.gauges} streams={streams} pending={valuesPending} onRemove={onRemoveGauge} onLimits={onLimits} />}
              {shown.panels.length > 0 && (
                <div className="dashboard">
                  {shown.panels.map((panel) => (
                    <PlotWindow
                      // A plot kept again under its name, or the plot of that name on another dashboard, is another
                      // window: the key makes React open it anew, with its own start
                      key={JSON.stringify([shown.name, panel])}
                      title={panel.name}
                      // flatMap drops the points that give an empty list: the streams that are not in the list
                      streams={panel.points.flatMap((point) => streams.find((stream) => stream.point === point) ?? [])}
                      start={panel.choice}
                      empty={NO_STREAMS}
                      live
                      actions={
                        <button type="button" aria-label={`Remove ${panel.name} from the dashboard`} title="Take this plot off the dashboard" onClick={() => onRemove(panel.name)}>
                          Remove
                        </button>
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </PolledBody>
      )}
    </>
  )
}

export default DashboardView
