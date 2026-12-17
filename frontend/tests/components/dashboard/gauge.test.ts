import { describe, expect, it } from 'vitest'
import { beyond, gaugeFraction, gaugeScale, scaleWith, stateParts } from '../../../src/components/dashboard/gauge'

describe('gaugeScale', () => {
  it('runs from the lowest to the highest of the values', () => {
    expect(gaugeScale([4, 2, 9], 5)).toEqual({ low: 2, high: 9 })
  })

  it('is widened to hold the newest reading', () => {
    expect(gaugeScale([4, 2, 9], 12)).toEqual({ low: 2, high: 12 })
    expect(gaugeScale([4, 2, 9], -1)).toEqual({ low: -1, high: 9 })
  })

  it('goes by the values alone while there is no newest reading, and by the reading alone while there are no values', () => {
    expect(gaugeScale([4, 2], null)).toEqual({ low: 2, high: 4 })
    expect(gaugeScale([], 7)).toEqual({ low: 7, high: 7 })
  })

  it('is null with nothing to go by', () => {
    expect(gaugeScale([], null)).toBeNull()
  })
})

describe('gaugeFraction', () => {
  it('is how far along the scale a value is, from 0 to 1', () => {
    expect(gaugeFraction(7.5, { low: 5, high: 15 })).toBe(0.25)
    expect(gaugeFraction(5, { low: 5, high: 15 })).toBe(0)
    expect(gaugeFraction(15, { low: 5, high: 15 })).toBe(1)
  })

  it('stays on the scale for a value beyond its ends', () => {
    expect(gaugeFraction(20, { low: 5, high: 15 })).toBe(1)
    expect(gaugeFraction(0, { low: 5, high: 15 })).toBe(0)
  })

  it('is null on a scale with no length or with its ends the wrong way round, and with no scale', () => {
    expect(gaugeFraction(7, { low: 7, high: 7 })).toBeNull()
    expect(gaugeFraction(7, { low: 9, high: 5 })).toBeNull()
    expect(gaugeFraction(7, null)).toBeNull()
  })
})

describe('scaleWith', () => {
  it('takes each end from the limits where one is set, and from where the stream has been where not', () => {
    const been = { low: 3, high: 8 }
    expect(scaleWith(been, {})).toEqual(been)
    expect(scaleWith(been, { low: 0, high: 150 })).toEqual({ low: 0, high: 150 })
    expect(scaleWith(been, { high: 150 })).toEqual({ low: 3, high: 150 })
    expect(scaleWith(been, { low: 0 })).toEqual({ low: 0, high: 8 })
  })

  it('needs no history when both limits are set, and is null while an end is not known', () => {
    expect(scaleWith(null, { low: 0, high: 150 })).toEqual({ low: 0, high: 150 })
    expect(scaleWith(null, { low: 0 })).toBeNull()
    expect(scaleWith(null, {})).toBeNull()
  })
})

describe('beyond', () => {
  it('says which limit a value is past, if any', () => {
    expect(beyond(160, { low: 0, high: 150 })).toBe('above')
    expect(beyond(-1, { low: 0, high: 150 })).toBe('below')
    expect(beyond(150, { low: 0, high: 150 })).toBeNull()
    expect(beyond(0, { low: 0, high: 150 })).toBeNull()
  })

  it('goes by the limits that are set only', () => {
    expect(beyond(1e9, { low: 0 })).toBeNull()
    expect(beyond(-1e9, {})).toBeNull()
  })
})

describe('stateParts', () => {
  it('splits a text reading into its state and the detail after the bar', () => {
    expect(stateParts('Run | Time Remaining: 00:29:45')).toEqual({ state: 'Run', detail: 'Time Remaining: 00:29:45' })
    expect(stateParts('OFF')).toEqual({ state: 'OFF', detail: '' })
  })
})
