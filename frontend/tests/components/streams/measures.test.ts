import { describe, expect, it } from 'vitest'
import { measureName, measureOf } from '../../../src/components/streams/measures'
import { CPU, PUMP_STATE } from '../../support/fixtures'

describe('measureOf', () => {
  it('is the substance when the stream has one, whatever its quantity kind', () => {
    const toc = { ...CPU, quantity_kind: 'quantitykind:AmountOfSubstanceFraction', substance: 'watr:Constituent-OrganicCarbon' }
    const ozone = { ...CPU, quantity_kind: 'quantitykind:MassConcentration', substance: 'watr:Disinfectant-Ozone' }
    expect(measureOf(toc)).toBe('watr:Constituent-OrganicCarbon')
    expect(measureOf(ozone)).toBe('watr:Disinfectant-Ozone')
  })

  it('is the quantity kind when there is no substance, and nothing when there is neither', () => {
    expect(measureOf(CPU)).toBe('quantitykind:DimensionlessRatio')
    expect(measureOf(PUMP_STATE)).toBeNull()
  })
})

describe('measureName', () => {
  it('uses the short name people say where there is one', () => {
    expect(measureName('watr:Constituent-OrganicCarbon')).toBe('TOC')
    expect(measureName('watr:Constituent-InorganicCarbon')).toBe('TIC')
    expect(measureName('quantitykind:Acidity')).toBe('pH')
  })

  it("otherwise reads the model's own name as words, without the kind of substance in front", () => {
    expect(measureName('watr:Constituent-DissolvedOxygen')).toBe('Dissolved oxygen')
    expect(measureName('watr:Disinfectant-Ozone')).toBe('Ozone')
    expect(measureName('quantitykind:VolumeFlowRate')).toBe('Volume flow rate')
    expect(measureName('http://qudt.org/vocab/quantitykind/Turbidity')).toBe('Turbidity')
  })
})
