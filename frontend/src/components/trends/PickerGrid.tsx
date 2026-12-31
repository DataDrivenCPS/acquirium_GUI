import { Fragment, useState } from 'react'
import type { Site, Stream } from '../../api/types'
import { cellKey, cellsOf, pressed, toggled } from './picker'

type PickerGridProps = {
  site: Site
  streams: Stream[]
  picked: string[] // the points of the picked streams
  onPick: (points: string[]) => void
}

// Picks streams by what they measure and where: a grid with a row for each parameter and a column for each place,
// in the order the water passes them. A cell holds the sensors (and lab results) of that parameter at that place; a
// click picks them, another click lets go of them. The name of a row picks the parameter everywhere, the name of a
// column everything at that place, so one can start from either side.
function PickerGrid({ site, streams, picked, onPick }: PickerGridProps) {
  const [detail, setDetail] = useState(false) // whether the rows of single valves and pumps are shown
  const cells = cellsOf(streams)
  const at = (parameter: string, location: string) => cells.get(cellKey(parameter, location)) ?? []
  // a row or a column with nothing in it is left out; so is equipment detail, unless asked for
  const rows = site.parameters.filter((parameter) => (detail || !parameter.detail) && site.locations.some((location) => at(parameter.id, location.id).length > 0))
  const columns = site.locations.filter((location) => rows.some((parameter) => at(parameter.id, location.id).length > 0))
  const toggle = (chosen: Stream[]) => onPick(toggled(picked, chosen))

  return (
    <>
      <div className="picker-scroll">
        <table className="picker">
          <thead>
            <tr>
              <td>
                {site.parameters.some((parameter) => parameter.detail) && (
                  <label className="picker-detail">
                    <input type="checkbox" checked={detail} onChange={(event) => setDetail(event.target.checked)} /> Valves and pumps
                  </label>
                )}
              </td>
              {columns.map((location) => {
                const chosen = rows.flatMap((parameter) => at(parameter.id, location.id))
                return (
                  <th key={location.id} scope="col">
                    <button type="button" className="picker-head" aria-pressed={pressed(chosen, picked)} title={`Everything at: ${location.label}`} onClick={() => toggle(chosen)}>
                      {location.label}
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((parameter, index) => {
              const chosen = columns.flatMap((location) => at(parameter.id, location.id))
              return (
                // Fragment groups the heading of a group with its first row, without a tag of its own on the page
                <Fragment key={parameter.id}>
                  {parameter.group !== rows[index - 1]?.group && (
                    <tr>
                      <th className="picker-group" colSpan={columns.length + 1} scope="colgroup">
                        {parameter.group}
                      </th>
                    </tr>
                  )}
                  <tr>
                    <th scope="row">
                      <button type="button" className="picker-head" aria-pressed={pressed(chosen, picked)} title={`${parameter.label} everywhere`} onClick={() => toggle(chosen)}>
                        {parameter.label}
                      </button>
                    </th>
                    {columns.map((location) => {
                      const here = at(parameter.id, location.id)
                      const sensors = here.filter((stream) => !stream.lab).length
                      const labs = here.length - sensors
                      return (
                        <td key={location.id}>
                          {here.length > 0 && (
                            <button
                              type="button"
                              className="picker-cell"
                              aria-pressed={pressed(here, picked)}
                              aria-label={`${parameter.label}, ${location.label}`}
                              title={here.map((stream) => stream.label ?? stream.point).join('\n')}
                              onClick={() => toggle(here)}
                            >
                              {sensors > 0 && sensors}
                              {labs > 0 && <span className="chart-key-lab" aria-hidden="true" />}
                              {labs > 1 && labs}
                            </button>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="muted picker-key">
        A number is how many sensors there are, <span className="chart-key-lab" aria-hidden="true" /> means lab results. Click a cell, a parameter, or a place.
      </p>
    </>
  )
}

export default PickerGrid
