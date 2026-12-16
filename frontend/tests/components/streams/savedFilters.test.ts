import { beforeEach, describe, expect, it } from 'vitest'
import { type Filters, loadSaved, sameFilters, storeSaved, withSaved, withoutSaved } from '../../../src/components/streams/savedFilters'

const TOC: Filters = { search: '', picks: { measure: ['watr:Constituent-OrganicCarbon'] }, order: null }
const UF: Filters = { search: 'uf', picks: { measure: ['quantitykind:Pressure'], signal: ['measurement'] }, order: 'flow' }

describe('sameFilters', () => {
  it('is true for filters that narrow the list alike: an emptied facet, the order of the picks and spaces around the search do not count', () => {
    expect(sameFilters(UF, { search: ' uf ', picks: { signal: ['measurement'], unit: [], measure: ['quantitykind:Pressure'] }, order: 'flow' })).toBe(true)
    expect(sameFilters({ ...TOC, picks: { measure: ['a', 'b'] } }, { ...TOC, picks: { measure: ['b', 'a'] } })).toBe(true)
  })

  it('is false when the search, a pick or the order differs', () => {
    expect(sameFilters(UF, { ...UF, search: 'ro' })).toBe(false)
    expect(sameFilters(UF, { ...UF, picks: { measure: ['quantitykind:Pressure'] } })).toBe(false)
    expect(sameFilters(UF, { ...UF, order: null })).toBe(false)
  })
})

describe('withSaved and withoutSaved', () => {
  it('adds filters under a name, by name, and replaces the ones already saved under it', () => {
    const saved = withSaved(withSaved([], 'UF pressures', UF), 'TOC train', TOC)
    expect(saved.map(({ name }) => name)).toEqual(['TOC train', 'UF pressures'])
    expect(withSaved(saved, ' TOC train ', UF)).toEqual([{ name: 'TOC train', filters: UF }, { name: 'UF pressures', filters: UF }])
  })

  it('takes one out by its name', () => {
    expect(withoutSaved([{ name: 'TOC train', filters: TOC }, { name: 'UF pressures', filters: UF }], 'TOC train')).toEqual([{ name: 'UF pressures', filters: UF }])
  })
})

describe('loadSaved and storeSaved', () => {
  beforeEach(() => localStorage.clear())

  it('reads back what was stored, and nothing before anything was', () => {
    expect(loadSaved()).toEqual([])
    storeSaved([{ name: 'TOC train', filters: TOC }])
    expect(loadSaved()).toEqual([{ name: 'TOC train', filters: TOC }])
  })

  it('leaves out what is not saved filters, so a damaged entry cannot break the page', () => {
    localStorage.setItem('acquirium-gui:stream-filters', 'not json')
    expect(loadSaved()).toEqual([])
    localStorage.setItem('acquirium-gui:stream-filters', JSON.stringify([{ name: 'TOC train', filters: TOC }, { name: 7 }, null, { name: 'half', filters: { search: 'x' } }, { name: 'bad order', filters: { ...TOC, order: 'sideways' } }]))
    expect(loadSaved()).toEqual([{ name: 'TOC train', filters: TOC }])
  })
})
