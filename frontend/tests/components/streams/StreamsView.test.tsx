import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Stream } from '../../../src/api/types'
import StreamsView from '../../../src/components/streams/StreamsView'
import { CPU, PUMP_STATE } from '../../support/fixtures'
import { mockFetch } from '../../support/mockFetch'

// CPU: DimensionlessRatio, PERCENT, a number, no source, a raw channel that sits nowhere.
// PUMP_STATE: no kind, no unit, text, from SCADA, on a pump that has no process.
const FLOW: Stream = { ...CPU, point: 'plant:flow', label: 'Feed flow', quantity_kind: 'quantitykind:VolumeFlowRate', unit: 'unit:M3-PER-HR', data_source: 'SCADA', latest_value: 42 }
const LEVEL: Stream = { ...CPU, point: 'plant:level', label: 'Tank level', data_source: 'Lab', latest_time: null, latest_value: null }
// A reactor that does two things, and a sensor on the pipe after the ozone generator
const UV: Stream = { ...PUMP_STATE, point: 'plant:uv', label: 'UV current', host: 'plant:lpuv', host_label: 'LPUV reactor', host_type: 'watr:UltravioletLightUnit', processes: ['watr:Process-AdvancedOxidation', 'watr:Process-UVIrradiation'] }
const TOC: Stream = { ...PUMP_STATE, point: 'plant:toc', label: 'TOC', host: 'plant:pipe', host_label: null, host_type: 's223:Connection', substance: 'watr:Constituent-OrganicCarbon', processes: ['watr:Process-Ozonation'] }

// The Streams page: a Filters block (a search bar, and a group of toggle buttons per facet) beside the list of streams
describe('StreamsView', () => {
  // the streams arrive sorted by label, as the backend sends them; the page keeps that order
  const open = async (streams: Stream[] = [CPU, FLOW, PUMP_STATE, LEVEL]) => {
    mockFetch({ 'GET /api/streams': { body: { source: 'live', streams } } })
    render(<StreamsView />)
    await screen.findByText(`${streams.length} of ${streams.length} streams`)
    return userEvent.setup()
  }
  const filters = () => within(screen.getByRole('region', { name: 'Filters' }))
  const list = () => within(screen.getByRole('region', { name: 'Streams' }))
  const toggle = (group: string, name: string) => within(filters().getByRole('group', { name: group })).getByRole('button', { name: new RegExp(`^${name} \\d+$`) })
  const toggles = (group: string) => within(filters().getByRole('group', { name: group })).getAllByRole('button').map((button) => button.textContent)
  const labels = () => list().getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent)
  // the row of the stream with this label (the label is the row's first cell; a Measures button can have the same name)
  const rowOf = (label: string) => list().getAllByRole('row').slice(1).find((row) => within(row).getAllByRole('cell')[0].textContent === label)!
  // the first cells of a stream's row: its label, its equipment and its processes
  const place = (label: string) => within(rowOf(label)).getAllByRole('cell').slice(0, 3).map((cell) => cell.textContent)

  beforeEach(() => localStorage.clear()) // saved filters are kept in the browser (see savedFilters.ts)

  it('has the Filters block before the Streams block and the Plot block, with a search bar and a group of toggle buttons per facet', async () => {
    await open()
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(['Filters', 'Streams', 'Plot'])
    expect(filters().getByRole('searchbox', { name: 'Search streams' })).toBeInTheDocument()
    expect(filters().getAllByRole('group').map((group) => within(group).getByRole('heading').textContent)).toEqual(['Measures', 'Signal', 'Equipment type', 'Quantity kind', 'Unit', 'Latest value', 'Plant model', 'Source']) // no stream has a process, so that one is left out
    expect(toggles('Signal')).toEqual(['Status 1', 'None 3'])
    expect(toggles('Measures')).toEqual(['Dimensionless ratio 2', 'Volume flow rate 1', 'None 1'])
    expect(toggles('Unit')).toEqual(['M3-PER-HR 1', 'PERCENT 2', 'None 1']) // by name, None last, each with its count
    expect(toggles('Latest value')).toEqual(['No reading 1', 'Number 2', 'Text 1'])
    for (const button of filters().getAllByRole('button', { name: /\d$/ })) expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(list().queryByRole('searchbox')).not.toBeInTheDocument() // the search bar is the Filters block's
    expect(labels()).toEqual(['CPU usage', 'Feed flow', 'Pump state', 'Tank level'])
  })

  it('lists each stream with its equipment and its processes, in place of its source and its property identifier', async () => {
    await open([CPU, PUMP_STATE, TOC, UV])
    expect(list().getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Label', 'Equipment', 'Process', 'Latest value', 'Unit', 'Measures', 'Latest reading (local time)'])
    expect(place('UV current')).toEqual(['UV current', 'LPUV reactor', 'AdvancedOxidation, UVIrradiation'])
    expect(place('Pump state')).toEqual(['Pump state', 'Booster pump', '—']) // a pump that is part of no process
    expect(place('TOC')).toEqual(['TOC', 'pipe', 'Ozonation']) // equipment with no label of its own goes by its name
    expect(place('CPU usage')).toEqual(['CPU usage', '—', '—']) // a raw channel sits nowhere
  })

  it('shows the identifier behind a name on hover: the stream on its label, the equipment, and the processes', async () => {
    await open([CPU, UV])
    expect(list().getByTitle('plant:uv')).toHaveTextContent('UV current')
    expect(list().getByTitle('plant:lpuv')).toHaveTextContent('LPUV reactor')
    expect(list().getByTitle('watr:Process-AdvancedOxidation, watr:Process-UVIrradiation')).toHaveTextContent('AdvancedOxidation, UVIrradiation')
    expect(list().queryByText('plant:uv')).not.toBeInTheDocument() // the identifier is not a column here
  })

  // Three TOC sensors along the plant and one the plant model does not place, as the backend sends them: by label
  const TRAIN: Stream[] = [
    { ...TOC, point: 'plant:toc-b', label: 'BAF effluent TOC', flow_position: 11 },
    { ...TOC, point: 'plant:toc-c', label: 'Chlorine contactor TOC', flow_position: 35 },
    { ...TOC, point: 'plant:toc-i', label: 'Inlet TOC', flow_position: 3 },
    { ...TOC, point: 'plant:toc-l', label: 'Lab TOC', flow_position: null },
  ]
  const orderBox = () => list().getByRole('combobox', { name: 'Order' })

  it('lists the streams by name, and along the flow once the Order box says so', async () => {
    const user = await open([CPU, ...TRAIN])
    expect(orderBox()).toHaveValue('name')
    expect(labels()).toEqual(['CPU usage', 'BAF effluent TOC', 'Chlorine contactor TOC', 'Inlet TOC', 'Lab TOC'])
    await user.selectOptions(orderBox(), 'Along the flow')
    expect(labels()).toEqual(['Inlet TOC', 'BAF effluent TOC', 'Chlorine contactor TOC', 'CPU usage', 'Lab TOC']) // the unplaced ones last
  })

  it('orders along the flow by itself while exactly one Measures group is picked, unless the Order box was set', async () => {
    const user = await open([CPU, ...TRAIN])
    await user.click(toggle('Measures', 'TOC'))
    expect(orderBox()).toHaveValue('flow')
    expect(labels()).toEqual(['Inlet TOC', 'BAF effluent TOC', 'Chlorine contactor TOC', 'Lab TOC'])
    await user.click(toggle('Measures', 'Dimensionless ratio')) // two groups: back to names
    expect(orderBox()).toHaveValue('name')
    await user.click(toggle('Measures', 'Dimensionless ratio'))
    await user.selectOptions(orderBox(), 'By name') // a choice made in the box stays
    expect(labels()).toEqual(['BAF effluent TOC', 'Chlorine contactor TOC', 'Inlet TOC', 'Lab TOC'])
    await user.click(filters().getByRole('button', { name: 'Clear filters' })) // and Clear filters forgets it
    await user.click(toggle('Measures', 'TOC'))
    expect(orderBox()).toHaveValue('flow')
  })

  it('says what each stream measures, by the name of its Measures group, where the GUI page shows the quantity kind', async () => {
    await open([CPU, PUMP_STATE, ...TRAIN])
    const measures = (label: string) => within(rowOf(label)).getAllByRole('cell')[5]
    expect(within(measures('Inlet TOC')).getByRole('button', { name: 'TOC' })).toHaveAttribute('title', expect.stringContaining('watr:Constituent-OrganicCarbon'))
    expect(within(measures('CPU usage')).getByRole('button', { name: 'Dimensionless ratio' })).toBeInTheDocument()
    expect(measures('Pump state')).toHaveTextContent('—') // measures nothing the model names
    expect(within(measures('Pump state')).queryByRole('button')).not.toBeInTheDocument()
  })

  it('jumps from a stream to its group along the flow, with that stream marked, so what is before and after it is above and below', async () => {
    const user = await open([CPU, PUMP_STATE, ...TRAIN])
    await user.type(filters().getByRole('searchbox', { name: 'Search streams' }), 'toc')
    await user.click(toggle('Plant model', 'Described'))
    await user.selectOptions(orderBox(), 'By name')
    await user.click(within(rowOf('BAF effluent TOC')).getByRole('button', { name: 'TOC' }))
    expect(filters().getByRole('searchbox', { name: 'Search streams' })).toHaveValue('') // the other filters are dropped
    expect(filters().getAllByRole('button', { pressed: true }).map((button) => button.textContent)).toEqual(['TOC 4'])
    expect(orderBox()).toHaveValue('flow')
    expect(labels()).toEqual(['Inlet TOC', 'BAF effluent TOC', 'Chlorine contactor TOC', 'Lab TOC'])
    expect(list().getAllByRole('row', { selected: true })).toEqual([rowOf('BAF effluent TOC')])
  })

  it('jumps from the keyboard too, and a click on the button does not also pick the row as a plain click would', async () => {
    const user = await open([CPU, ...TRAIN])
    await user.click(rowOf('CPU usage'))
    within(rowOf('Inlet TOC')).getByRole('button', { name: 'TOC' }).focus()
    await user.keyboard('{Enter}')
    expect(labels()).toEqual(['Inlet TOC', 'BAF effluent TOC', 'Chlorine contactor TOC', 'Lab TOC'])
    expect(list().getAllByRole('row', { selected: true })).toEqual([rowOf('Inlet TOC')])
  })

  const search = () => filters().getByRole('searchbox', { name: 'Search streams' })
  const nameBox = () => filters().getByRole('textbox', { name: 'Name for these filters' })
  const savedButton = (name: string) => within(filters().getByRole('group', { name: 'Saved' })).getByRole('button', { name })
  const saveAs = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.type(nameBox(), name)
    await user.click(filters().getByRole('button', { name: 'Save' }))
  }

  it('offers to save the filters only while something filters, and only under a name', async () => {
    const user = await open()
    expect(filters().queryByRole('group', { name: 'Saved' })).not.toBeInTheDocument()
    await user.click(toggle('Unit', 'PERCENT'))
    expect(filters().getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.type(nameBox(), 'Percent')
    expect(filters().getByRole('button', { name: 'Save' })).toBeEnabled()
  })

  it('saves the search, the picks and the order under a name, as a button that brings them back', async () => {
    const user = await open()
    await user.type(search(), 'tank')
    await user.click(toggle('Unit', 'PERCENT'))
    await user.selectOptions(orderBox(), 'Along the flow')
    await saveAs(user, 'Tank percent')
    expect(nameBox()).toHaveValue('') // ready for the next name
    expect(savedButton('Tank percent')).toHaveAttribute('aria-pressed', 'true') // these are the filters in force
    await user.click(filters().getByRole('button', { name: 'Clear filters' }))
    expect(savedButton('Tank percent')).toHaveAttribute('aria-pressed', 'false')
    expect(labels()).toHaveLength(4)
    await user.click(savedButton('Tank percent'))
    expect(search()).toHaveValue('tank')
    expect(toggle('Unit', 'PERCENT')).toHaveAttribute('aria-pressed', 'true')
    expect(orderBox()).toHaveValue('flow')
    expect(labels()).toEqual(['Tank level'])
  })

  it('keeps the saved filters for the next visit, and deletes one with its delete button', async () => {
    const user = await open()
    await user.click(toggle('Unit', 'PERCENT'))
    await saveAs(user, 'Percent')
    await user.click(toggle('Unit', 'M3-PER-HR'))
    await saveAs(user, 'Flow and percent')
    cleanup() // leave the page and come back
    const again = await open()
    expect(within(filters().getByRole('group', { name: 'Saved' })).getAllByRole('button').map((button) => button.textContent)).toEqual(['Flow and percent', '×', 'Percent', '×'])
    await again.click(savedButton('Percent'))
    expect(labels()).toEqual(['CPU usage', 'Tank level'])
    await again.click(filters().getByRole('button', { name: 'Delete Percent' }))
    expect(filters().queryByRole('button', { name: 'Percent' })).not.toBeInTheDocument()
    expect(toggle('Unit', 'PERCENT')).toHaveAttribute('aria-pressed', 'true') // deleting does not touch the filters in force
    cleanup()
    await open()
    expect(within(filters().getByRole('group', { name: 'Saved' })).getAllByRole('button').map((button) => button.textContent)).toEqual(['Flow and percent', '×'])
  })

  it('lists the streams while their newest values are still being read, with an ellipsis for each, then fills the values in', async () => {
    let answer: (reply: { body: unknown }) => void = () => {}
    mockFetch({
      'GET /api/streams': () => new Promise((resolve) => (answer = resolve)), // answers when the test says so
      'GET /api/streams?readings=false': { body: { source: 'live', streams: [CPU, FLOW, PUMP_STATE].map((stream) => ({ ...stream, latest_time: null, latest_value: null })) } },
    })
    render(<StreamsView />)
    expect(await list().findByText('Reading the newest values…')).toBeInTheDocument()
    expect(labels()).toEqual(['CPU usage', 'Feed flow', 'Pump state'])
    // the Latest value cell and the Latest reading cell of a stream's row
    const reading = (label: string) => [3, 6].map((cell) => within(rowOf(label)).getAllByRole('cell')[cell].textContent)
    expect(reading('CPU usage')).toEqual(['…', '…']) // not the dash, which says a stream has no reading
    expect(toggles('Unit')).toEqual(['M3-PER-HR 1', 'PERCENT 1', 'None 1']) // the other facets work already
    expect(filters().queryByRole('group', { name: 'Latest value' })).not.toBeInTheDocument() // nothing to choose from yet
    answer({ body: { source: 'live', streams: [CPU, FLOW, PUMP_STATE] } })
    expect(await list().findByRole('cell', { name: '15.5' })).toBeInTheDocument()
    expect(list().queryByText('Reading the newest values…')).not.toBeInTheDocument()
    expect(reading('Pump state')[0]).toBe('running')
    expect(toggles('Latest value')).toEqual(['Number 2', 'Text 1'])
  })

  it('narrows the list with the search bar', async () => {
    const user = await open()
    await user.type(filters().getByRole('searchbox', { name: 'Search streams' }), 'scada flow')
    expect(list().getByText('1 of 4 streams')).toBeInTheDocument()
    expect(labels()).toEqual(['Feed flow'])
  })

  it('narrows the list to a picked value, and widens it with a second value of the same facet', async () => {
    const user = await open()
    await user.click(toggle('Unit', 'PERCENT'))
    expect(toggle('Unit', 'PERCENT')).toHaveAttribute('aria-pressed', 'true')
    expect(list().getByText('2 of 4 streams')).toBeInTheDocument()
    expect(labels()).toEqual(['CPU usage', 'Tank level'])
    await user.click(toggle('Unit', 'M3-PER-HR'))
    expect(labels()).toEqual(['CPU usage', 'Feed flow', 'Tank level'])
  })

  it('narrows further with a pick in a second facet, and with the search on top', async () => {
    const user = await open()
    await user.click(toggle('Source', 'SCADA'))
    await user.click(toggle('Latest value', 'Number'))
    expect(labels()).toEqual(['Feed flow'])
    await user.click(toggle('Latest value', 'Text'))
    expect(labels()).toEqual(['Feed flow', 'Pump state'])
    await user.type(filters().getByRole('searchbox', { name: 'Search streams' }), 'pump')
    expect(labels()).toEqual(['Pump state'])
  })

  it('counts on each button the streams it would show, given the search and the other facets, and disables one that would show none', async () => {
    const user = await open()
    await user.click(toggle('Source', 'Lab'))
    expect(toggles('Unit')).toEqual(['M3-PER-HR 0', 'PERCENT 1', 'None 0'])
    expect(toggle('Unit', 'M3-PER-HR')).toBeDisabled()
    expect(toggle('Unit', 'PERCENT')).toBeEnabled()
    expect(toggles('Source')).toEqual(['Lab 1', 'SCADA 2', 'None 1']) // its own pick does not narrow its own counts
    await user.type(filters().getByRole('searchbox', { name: 'Search streams' }), 'flow')
    expect(toggles('Source')).toEqual(['Lab 0', 'SCADA 1', 'None 0'])
    expect(toggle('Source', 'Lab')).toBeEnabled() // a picked button stays usable, so it can be un-picked
  })

  it('narrows by where a stream sits: its process, the type of its equipment, and whether the plant model describes it', async () => {
    const user = await open([CPU, PUMP_STATE, TOC, UV])
    expect(toggles('Process')).toEqual(['AdvancedOxidation 1', 'Ozonation 1', 'UVIrradiation 1', 'None 2'])
    expect(toggles('Equipment type')).toEqual(['Connection 1', 'Pump 1', 'UltravioletLightUnit 1', 'None 1'])
    expect(toggles('Measures')).toEqual(['Dimensionless ratio 1', 'TOC 1', 'None 2'])
    expect(toggles('Plant model')).toEqual(['Described 3', 'Not described 1'])
    await user.click(toggle('Process', 'UVIrradiation'))
    expect(labels()).toEqual(['UV current']) // the reactor does two things, and is found under either
    await user.click(toggle('Process', 'Ozonation'))
    expect(labels()).toEqual(['TOC', 'UV current'])
    await user.click(toggle('Equipment type', 'Connection'))
    expect(labels()).toEqual(['TOC'])
    await user.click(filters().getByRole('button', { name: 'Clear filters' }))
    await user.click(toggle('Plant model', 'Not described'))
    expect(labels()).toEqual(['CPU usage'])
  })

  it('searches the equipment, the process and the substance too', async () => {
    const user = await open([CPU, PUMP_STATE, TOC, UV])
    const search = filters().getByRole('searchbox', { name: 'Search streams' })
    await user.type(search, 'lpuv oxidation')
    expect(labels()).toEqual(['UV current'])
    await user.clear(search)
    await user.type(search, 'organic')
    expect(labels()).toEqual(['TOC'])
  })

  it('takes a pick off on a second click', async () => {
    const user = await open()
    await user.click(toggle('Unit', 'PERCENT'))
    await user.click(toggle('Unit', 'PERCENT'))
    expect(toggle('Unit', 'PERCENT')).toHaveAttribute('aria-pressed', 'false')
    expect(list().getByText('4 of 4 streams')).toBeInTheDocument()
  })

  it('clears the search and every pick with Clear filters, which is disabled while there is nothing to clear', async () => {
    const user = await open()
    const clear = filters().getByRole('button', { name: 'Clear filters' })
    expect(clear).toBeDisabled()
    await user.type(filters().getByRole('searchbox', { name: 'Search streams' }), 'cpu')
    await user.click(toggle('Unit', 'PERCENT'))
    expect(labels()).toEqual(['CPU usage'])
    await user.click(clear)
    expect(filters().getByRole('searchbox', { name: 'Search streams' })).toHaveValue('')
    expect(toggle('Unit', 'PERCENT')).toHaveAttribute('aria-pressed', 'false')
    expect(list().getByText('4 of 4 streams')).toBeInTheDocument()
    expect(clear).toBeDisabled()
  })

  it('says so when no stream passes the filters', async () => {
    const user = await open()
    await user.type(filters().getByRole('searchbox', { name: 'Search streams' }), 'nothing like this')
    expect(list().getByText('No streams match the filters.')).toBeInTheDocument()
  })

  it('leaves out a facet in which every stream has the same value, since there is nothing to choose', async () => {
    await open([CPU, { ...FLOW, data_source: null }])
    expect(filters().queryByRole('group', { name: 'Source' })).not.toBeInTheDocument()
    expect(filters().getByRole('group', { name: 'Unit' })).toBeInTheDocument()
  })

  it('shows the search bar and no facets while the backend has not answered', async () => {
    mockFetch({}) // every request fails, like a backend that is still starting
    render(<StreamsView />)
    expect(await list().findByText('Waiting for the backend to start…')).toBeInTheDocument()
    expect(filters().getByRole('searchbox', { name: 'Search streams' })).toBeInTheDocument()
    expect(filters().queryByRole('group')).not.toBeInTheDocument()
  })

  it('keeps its own picked rows: a click picks a stream and Ctrl-click adds another', async () => {
    const user = await open()
    await user.click(rowOf('CPU usage'))
    expect(rowOf('CPU usage')).toHaveAttribute('aria-selected', 'true')
    expect(rowOf('Pump state')).toHaveAttribute('aria-selected', 'false')
    await user.keyboard('{Control>}')
    await user.click(rowOf('Pump state'))
    expect(list().getAllByRole('row', { selected: true })).toHaveLength(2)
  })

  // The Plot block under the list: a chart per picked stream (PlotWindow.test.tsx covers the block itself)
  const plot = () => within(screen.getByRole('region', { name: 'Plot' }))
  const charts = () => plot().queryAllByRole('figure').map((figure) => figure.getAttribute('aria-label'))

  it('plots the picked streams, in the order of the list', async () => {
    const user = await open([CPU, ...TRAIN])
    expect(charts()).toEqual([])
    await user.click(rowOf('Chlorine contactor TOC'))
    expect(charts()).toEqual(['Chlorine contactor TOC'])
    await user.keyboard('{Control>}')
    await user.click(rowOf('Inlet TOC'))
    await user.keyboard('{/Control}')
    expect(charts()).toEqual(['Chlorine contactor TOC', 'Inlet TOC']) // by name, like the list
    await user.selectOptions(orderBox(), 'Along the flow')
    expect(charts()).toEqual(['Inlet TOC', 'Chlorine contactor TOC'])
  })

  it('keeps plotting a picked stream that the filters no longer list', async () => {
    const user = await open([CPU, ...TRAIN])
    await user.click(rowOf('Inlet TOC'))
    await user.type(filters().getByRole('searchbox', { name: 'Search streams' }), 'cpu')
    expect(labels()).toEqual(['CPU usage'])
    expect(charts()).toEqual(['Inlet TOC'])
  })

  it("unpicks a stream when its chart's button takes it off the plot", async () => {
    const user = await open()
    await user.click(rowOf('CPU usage'))
    await user.click(plot().getByRole('button', { name: 'Remove CPU usage from the plot' }))
    expect(charts()).toEqual([])
    expect(rowOf('CPU usage')).toHaveAttribute('aria-selected', 'false')
  })
})
