import { describe, expect, it } from 'vitest'
import type { Stream } from '../../../src/api/types'
import { FACETS, NO_VALUE, facetOptions, matchesPicks, togglePick } from '../../../src/components/streams/facets'
import { CPU, PUMP_STATE } from '../../support/fixtures'

// CPU: DimensionlessRatio, PERCENT, a number, no source, a raw channel that sits nowhere.
// PUMP_STATE: no kind, no unit, text, from SCADA, on a pump that has no process.
const FLOW: Stream = { ...CPU, point: 'plant:flow', label: 'Feed flow', quantity_kind: 'quantitykind:VolumeFlowRate', unit: 'unit:M3-PER-HR', data_source: 'SCADA', latest_value: 42 }
const LEVEL: Stream = { ...CPU, point: 'plant:level', label: 'Tank level', data_source: 'Lab', latest_time: null, latest_value: null }
const ALL = [CPU, PUMP_STATE, FLOW, LEVEL]
// A reactor that does two things, and a sensor on the pipe after the ozone generator
const UV: Stream = { ...PUMP_STATE, point: 'plant:uv', label: 'UV current', host_type: 'watr:UltravioletLightUnit', processes: ['watr:Process-AdvancedOxidation', 'watr:Process-UVIrradiation'] }
const TOC: Stream = { ...PUMP_STATE, point: 'plant:toc', label: 'TOC', host_type: 's223:Connection', substance: 'watr:Constituent-OrganicCarbon', processes: ['watr:Process-Ozonation'] }
const PLANT = [CPU, PUMP_STATE, UV, TOC]
const facet = (key: string) => FACETS.find((one) => one.key === key)!
const points = (streams: Stream[]) => streams.map((stream) => stream.point)

describe('FACETS', () => {
  it('offers what a stream measures, then where it sits, then the details of its data, in that order', () => {
    expect(FACETS.map(({ title }) => title)).toEqual(['Measures', 'Signal', 'Process', 'Equipment type', 'Quantity kind', 'Unit', 'Latest value', 'Plant model', 'Source'])
  })

  it('files the latest value as a number, text or no reading', () => {
    const { valueOf, label } = facet('value')
    expect([CPU, PUMP_STATE, LEVEL].map((stream) => label(valueOf(stream) as string))).toEqual(['Number', 'Text', 'No reading'])
  })

  it('files a stream as described in the plant model, or not', () => {
    const { valueOf, label } = facet('described')
    expect([CPU, PUMP_STATE].map((stream) => label(valueOf(stream) as string))).toEqual(['Not described', 'Described'])
  })

  it('names a process without the Process- every process starts with', () => {
    expect(facet('process').label('watr:Process-UVIrradiation')).toBe('UVIrradiation')
    expect(facet('host_type').label('watr:Pump')).toBe('Pump')
  })
})

describe('the Measures facet', () => {
  it('files a stream under its substance when it has one, else under its quantity kind, by the name people say', () => {
    const { valueOf, label } = facet('measure')
    const ph: Stream = { ...CPU, quantity_kind: 'quantitykind:Acidity' }
    expect([TOC, ph, FLOW].map((stream) => label(valueOf(stream) as string))).toEqual(['TOC', 'pH', 'Volume flow rate'])
    expect(valueOf(PUMP_STATE)).toBeNull() // measures nothing the model names
  })

  it('puts streams of one substance in one group, whatever their quantity kind and unit', () => {
    const ppm: Stream = { ...TOC, point: 'plant:o3-ppm', quantity_kind: 'quantitykind:AmountOfSubstanceFraction', unit: 'unit:PPM', substance: 'watr:Disinfectant-Ozone' }
    const mgl: Stream = { ...TOC, point: 'plant:o3-mgl', quantity_kind: 'quantitykind:MassConcentration', unit: 'unit:MilliGM-PER-L', substance: 'watr:Disinfectant-Ozone' }
    expect(facetOptions(facet('measure'), [ppm, mgl, TOC], [ppm, mgl, TOC]).map(({ label, count }) => [label, count])).toEqual([['Ozone', 2], ['TOC', 1]])
  })
})

describe('the Signal facet', () => {
  const { valueOf, label } = facet('signal')
  const typed = (property_type: string | null): Stream => ({ ...CPU, property_type })

  it('files a stream as a measurement, a status or a command by the class of its property', () => {
    const classes = ['s223:QuantifiableObservableProperty', 's223:EnumeratedObservableProperty', 's223:QuantifiableActuatableProperty', 's223:EnumeratedActuatableProperty', 's223:Property']
    expect(classes.map((cls) => label(valueOf(typed(cls)) as string))).toEqual(['Measurement', 'Status', 'Command', 'Command', 'Measurement'])
  })

  it('has nothing for a raw channel, nor for a stream from a backend that does not send the class yet', () => {
    expect(valueOf(typed(null))).toBeNull()
    const { property_type: _, ...older } = CPU
    expect(valueOf(older as Stream)).toBeNull()
  })
})

describe('matchesPicks', () => {
  it('lets every stream through while nothing is picked', () => {
    expect(points(ALL.filter((stream) => matchesPicks(stream, {})))).toEqual(points(ALL))
    expect(points(ALL.filter((stream) => matchesPicks(stream, { unit: [] })))).toEqual(points(ALL))
  })

  it('widens with each value picked in one facet', () => {
    expect(points(ALL.filter((stream) => matchesPicks(stream, { unit: ['unit:PERCENT'] })))).toEqual([CPU.point, LEVEL.point])
    expect(points(ALL.filter((stream) => matchesPicks(stream, { unit: ['unit:PERCENT', 'unit:M3-PER-HR'] })))).toEqual([CPU.point, FLOW.point, LEVEL.point])
  })

  it('narrows with picks in a second facet', () => {
    expect(points(ALL.filter((stream) => matchesPicks(stream, { unit: ['unit:PERCENT'], value: ['number'] })))).toEqual([CPU.point])
  })

  it('files a stream with no value under NO_VALUE, which can be picked like any other', () => {
    expect(points(ALL.filter((stream) => matchesPicks(stream, { unit: [NO_VALUE] })))).toEqual([PUMP_STATE.point])
  })

  it('files a stream with several values in a facet under each of them', () => {
    expect(points(PLANT.filter((stream) => matchesPicks(stream, { process: ['watr:Process-UVIrradiation'] })))).toEqual([UV.point])
    expect(points(PLANT.filter((stream) => matchesPicks(stream, { process: ['watr:Process-AdvancedOxidation', 'watr:Process-Ozonation'] })))).toEqual([UV.point, TOC.point])
    expect(points(PLANT.filter((stream) => matchesPicks(stream, { process: [NO_VALUE] })))).toEqual([CPU.point, PUMP_STATE.point])
  })

  it('can leave one facet out, for counting that facet\'s own buttons', () => {
    const picks = { unit: ['unit:PERCENT'], value: ['number'] }
    expect(points(ALL.filter((stream) => matchesPicks(stream, picks, 'unit')))).toEqual([CPU.point, FLOW.point])
  })
})

describe('facetOptions', () => {
  it('lists every value by its readable name, None last, with how many candidates have it', () => {
    expect(facetOptions(facet('unit'), ALL, ALL)).toEqual([
      { value: 'unit:M3-PER-HR', label: 'M3-PER-HR', count: 1 },
      { value: 'unit:PERCENT', label: 'PERCENT', count: 2 },
      { value: NO_VALUE, label: 'None', count: 1 },
    ])
  })

  it('counts a stream with several values once under each', () => {
    expect(facetOptions(facet('process'), PLANT, PLANT).map(({ label, count }) => [label, count])).toEqual([
      ['AdvancedOxidation', 1], ['Ozonation', 1], ['UVIrradiation', 1], ['None', 2],
    ])
  })

  it('keeps a value no candidate has, with a count of 0, so its button does not disappear as the list narrows', () => {
    expect(facetOptions(facet('unit'), ALL, [CPU]).map(({ label, count }) => [label, count])).toEqual([['M3-PER-HR', 0], ['PERCENT', 1], ['None', 0]])
  })

  it('keeps a picked value that no stream has any more, so it can still be un-picked', () => {
    expect(facetOptions(facet('data_source'), [PUMP_STATE], [PUMP_STATE], ['Historian'])).toEqual([
      { value: 'Historian', label: 'Historian', count: 0 },
      { value: 'SCADA', label: 'SCADA', count: 1 },
    ])
  })
})

describe('togglePick', () => {
  it('adds a value, and takes it out again', () => {
    const picked = togglePick({}, 'unit', 'unit:PERCENT')
    expect(picked).toEqual({ unit: ['unit:PERCENT'] })
    expect(togglePick(picked, 'unit', 'unit:PERCENT')).toEqual({ unit: [] })
  })

  it('leaves the other facets as they were', () => {
    expect(togglePick({ unit: ['unit:PERCENT'] }, 'value', 'text')).toEqual({ unit: ['unit:PERCENT'], value: ['text'] })
  })
})
