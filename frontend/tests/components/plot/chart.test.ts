import { describe, expect, it } from 'vitest'
import type { SeriesStates } from '../../../src/api/types'
import {
  bucketAt,
  bucketName,
  laneLabel,
  lettersIn,
  mainKind,
  mainState,
  marginFor,
  readoutValue,
  shortTime,
  stateBars,
  stateBuckets,
  stateStops,
  tickLabel,
  toBoxTime,
  windowBetween,
  withGaps,
} from '../../../src/components/plot/chart'

const MINUTE = 60_000
const EVERY = 5 * MINUTE // buckets of 5 minutes
const T = Date.parse('2026-12-15T15:00:00Z') // the start of the first bucket

describe('withGaps', () => {
  it('gives the line a point per bucket while no bucket is missing', () => {
    expect(withGaps([T, T + EVERY, T + 2 * EVERY], [1, 2, 3], EVERY)).toEqual([
      { time: T, value: 1 },
      { time: T + EVERY, value: 2 },
      { time: T + 2 * EVERY, value: 3 },
    ])
  })

  it('breaks the line where buckets are missing, so it does not run across a silent hour', () => {
    const points = withGaps([T, T + EVERY, T + 12 * EVERY], [1, 2, 3], EVERY)
    expect(points.map((point) => point.value)).toEqual([1, 2, null, 3])
  })

  it('has no points for no buckets', () => {
    expect(withGaps([], [], EVERY)).toEqual([])
  })

  it('joins the points of a stream that reads less often than the buckets are long, where every other bucket is missing', () => {
    // a reading every 10 minutes, in buckets of 5
    const points = withGaps([T, T + 2 * EVERY, T + 4 * EVERY, T + 6 * EVERY], [1, 2, 3, 4], EVERY)
    expect(points.map((point) => point.value)).toEqual([1, 2, 3, 4])
  })

  it('still breaks the line of such a stream where it was silent for longer than it usually is', () => {
    const points = withGaps([T, T + 2 * EVERY, T + 4 * EVERY, T + 20 * EVERY, T + 22 * EVERY], [1, 2, 3, 4, 5], EVERY)
    expect(points.map((point) => point.value)).toEqual([1, 2, 3, null, 4, 5])
  })
})

describe('bucketAt', () => {
  const times = [T, T + EVERY, T + 12 * EVERY]

  it('finds the bucket a time is in, from its start up to the start of the next', () => {
    expect(bucketAt(times, T, EVERY)).toBe(0)
    expect(bucketAt(times, T + EVERY + 4 * MINUTE, EVERY)).toBe(1)
    expect(bucketAt(times, T + 12 * EVERY + 1, EVERY)).toBe(2)
  })

  it('finds none where the bucket was left out: in a gap, before the first and after the last', () => {
    expect(bucketAt(times, T + 2 * EVERY, EVERY)).toBe(-1)
    expect(bucketAt(times, T - 1, EVERY)).toBe(-1)
    expect(bucketAt(times, T + 13 * EVERY, EVERY)).toBe(-1)
    expect(bucketAt([], T, EVERY)).toBe(-1)
  })
})

describe('bucketName', () => {
  it('says a bucket size in words', () => {
    expect(bucketName(300)).toBe('5 minutes')
    expect(bucketName(1800)).toBe('30 minutes')
    expect(bucketName(3600)).toBe('one hour')
    expect(bucketName(7200)).toBe('2 hours')
    expect(bucketName(86400)).toBe('one day')
    expect(bucketName(10)).toBe('10 seconds')
    expect(bucketName(1)).toBe('one second')
    expect(bucketName(90)).toBe('90 seconds') // not a whole number of minutes
  })
})

describe('tickLabel', () => {
  // new Date(year, month, ...) is in this computer's time zone, like the labels, so these hold anywhere
  it('is the time of day inside a day, and the date at midnight', () => {
    expect(tickLabel(new Date(2026, 11, 15, 9, 30))).toBe('09:30')
    expect(tickLabel(new Date(2026, 11, 15, 18, 0))).toBe('18:00')
    expect(tickLabel(new Date(2026, 11, 15))).toBe('Dec 15')
  })

  it('has the seconds inside a minute, for a range of a few minutes', () => {
    expect(tickLabel(new Date(2026, 11, 15, 9, 30, 20))).toBe('09:30:20')
  })

  it('is the month on its first day, and the year on the first of January', () => {
    expect(tickLabel(new Date(2026, 11, 1))).toBe('Dec')
    expect(tickLabel(new Date(2026, 0, 1))).toBe('2026')
  })
})

describe('readoutValue', () => {
  it('keeps four digits that say something, however small the number', () => {
    expect(readoutValue(14.028331)).toBe('14.03')
    expect(readoutValue(0.00012346)).toBe('0.0001235')
    expect(readoutValue(0)).toBe('0')
    expect(readoutValue(-2.5)).toBe('-2.5')
  })

  it('rounds a large number to a whole one, with thousands separators', () => {
    expect(readoutValue(12345.6)).toBe('12,346')
  })
})

describe('shortTime', () => {
  it('is the date and the time to the minute, or to the second when asked', () => {
    expect(shortTime(Date.parse('2026-12-15T16:00:05Z'), 'UTC')).toBe('2026-12-15 16:00')
    expect(shortTime(Date.parse('2026-12-15T16:00:05Z'), 'UTC', true)).toBe('2026-12-15 16:00:05')
  })
})

// A valve over 12 buckets: OFF, then ON from bucket 5 to bucket 8, then OFF again. The state changes inside buckets
// 5 and 8, which the two states therefore share: bucket 5 is 0.4 OFF and 0.6 ON, bucket 8 is 0.2 ON and 0.8 OFF.
const VALVE: SeriesStates = { names: ['OFF', 'ON'], spans: [[[0, 4, 1], [5, 5, 0.4], [8, 8, 0.8], [9, 11, 1]], [[5, 5, 0.6], [6, 7, 1], [8, 8, 0.2]]], newest: 'OFF', until: '2026-12-15T15:57:00+00:00', cut: null }

describe('stateBuckets', () => {
  it('counts the buckets that have a state, each once however many states it has', () => {
    expect(stateBuckets(VALVE)).toBe(12)
    expect(stateBuckets({ ...VALVE, names: ['LOW'], spans: [[[3, 3, 1], [7, 8, 1]]] })).toBe(3)
  })

  it('is none for a stream with no text', () => {
    expect(stateBuckets(null)).toBe(0)
  })
})

describe('mainKind', () => {
  it('is what fills more of the buckets: the numbers or the text', () => {
    expect(mainKind(59, null)).toBe('numbers')
    expect(mainKind(59, { ...VALVE, names: ['LOW'], spans: [[[3, 3, 1]]] })).toBe('numbers') // a stray text reading among numbers
    expect(mainKind(1, VALVE)).toBe('states') // a stray number among text
    expect(mainKind(0, VALVE)).toBe('states')
    expect(mainKind(12, VALVE)).toBe('numbers') // as many of each: the numbers
  })

  it('is none for a stream with no readings', () => {
    expect(mainKind(0, null)).toBe('none')
  })
})

describe('stateStops', () => {
  it('lists the buckets in which a state begins, in order and each once', () => {
    expect(stateStops(VALVE)).toEqual([0, 5, 8]) // not 9, where OFF only goes from a share to the whole bucket
    expect(stateStops({ ...VALVE, names: ['A', 'B'], spans: [[[4, 6, 1]], [[4, 4, 1], [9, 9, 1]]] })).toEqual([4, 9])
  })
})

describe('mainState', () => {
  it('is the state of a bucket that has one state', () => {
    expect(mainState(VALVE, 6)).toBe('ON')
    expect(mainState(VALVE, 2)).toBe('OFF')
  })

  it('is the state the stream is in for most of a bucket that has several', () => {
    expect(mainState(VALVE, 5)).toBe('ON') // 0.6 ON and 0.4 OFF
    expect(mainState(VALVE, 8)).toBe('OFF') // 0.8 OFF and 0.2 ON
  })

  it('is the first by name of two states with the same share', () => {
    expect(mainState({ ...VALVE, spans: [[[0, 0, 0.5]], [[0, 0, 0.5]]] }, 0)).toBe('OFF')
  })

  it('is empty for a bucket outside the readings', () => {
    expect(mainState(VALVE, 12)).toBe('')
    expect(mainState(VALVE, -1)).toBe('')
  })
})

describe('stateBars', () => {
  it('gives each state bars over the buckets it has, main where it has most of the bucket', () => {
    expect(stateBars(VALVE)).toEqual([
      [{ first: 0, last: 4, main: true }, { first: 5, last: 5, main: false }, { first: 8, last: 11, main: true }],
      [{ first: 5, last: 7, main: true }, { first: 8, last: 8, main: false }],
    ])
  })

  it('has one main state in a bucket: of two with the same share, the first by name', () => {
    const halves = stateBars({ ...VALVE, spans: [[[0, 1, 0.5]], [[0, 1, 0.5]]] })
    expect(halves).toEqual([[{ first: 0, last: 1, main: true }], [{ first: 0, last: 1, main: false }]])
  })

  it('counts a state as main with less than half of a bucket when the others have less still', () => {
    const thirds = stateBars({ ...VALVE, names: ['A', 'B', 'C'], spans: [[[0, 0, 0.3]], [[0, 0, 0.4]], [[0, 0, 0.3]]] })
    expect(thirds.map(([bar]) => bar.main)).toEqual([false, true, false])
  })

  it('names as main the state that mainState does', () => {
    const bars = stateBars(VALVE)
    for (let bucket = 0; bucket < 12; bucket++) {
      const main = VALVE.names.filter((_, row) => bars[row].some((bar) => bar.main && bar.first <= bucket && bucket <= bar.last))
      expect(main).toEqual([mainState(VALVE, bucket)])
    }
  })
})

describe('laneLabel', () => {
  it('keeps a name that fits, and cuts a longer one to the letters there is room for', () => {
    expect(laneLabel('OFF', 7)).toBe('OFF')
    expect(laneLabel('NO FLOW', 7)).toBe('NO FLOW')
    expect(laneLabel('Manual Control', 7)).toBe('Manual' + String.fromCharCode(0x2026)) // 0x2026 is the three dots in one character
    expect(laneLabel('Manual Control', 14)).toBe('Manual Control')
  })
})

describe('marginFor', () => {
  it('is a margin wide enough for a label of that many letters, and wider for more', () => {
    for (const letters of [3, 7, 14, 17]) expect(lettersIn(marginFor(letters))).toBeGreaterThanOrEqual(letters)
    expect(marginFor(17)).toBeGreaterThan(marginFor(7))
  })
})

describe('toBoxTime', () => {
  it('writes a time the way a date-and-time box holds it', () => {
    expect(toBoxTime(Date.parse('2026-12-15T16:03:14Z'), 'UTC')).toBe('2026-12-15T16:03')
  })

  it('writes this computer\'s time by default, which is what the box shows', () => {
    expect(toBoxTime(new Date(2026, 11, 15, 9, 3).getTime())).toBe('2026-12-15T09:03')
  })
})

describe('windowBetween', () => {
  it('reads the two boxes as times on this computer, and gives the start and the end the backend takes', () => {
    expect(windowBetween('2026-12-01T00:00', '2026-12-04T12:30')).toEqual({
      start: new Date(2026, 11, 1).toISOString(),
      end: new Date(2026, 11, 4, 12, 30).toISOString(),
    })
  })

  it('is nothing while a box is empty, or while From is not before To', () => {
    expect(windowBetween('', '2026-12-04T12:30')).toBeNull()
    expect(windowBetween('2026-12-01T00:00', '')).toBeNull()
    expect(windowBetween('2026-12-04T12:30', '2026-12-01T00:00')).toBeNull()
    expect(windowBetween('2026-12-01T00:00', '2026-12-01T00:00')).toBeNull()
  })
})
