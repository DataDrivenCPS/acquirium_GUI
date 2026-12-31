import { bisectRight, extent, median, scaleUtc, utcDay, utcFormat, utcMinute, utcMonth, utcYear } from 'd3'
import type { LabSample, SeriesRange, SeriesStates } from '../../api/types'
import { clockZone, fromWall, toWall } from '../../clock'
import { formatTime } from '../../format'

// The small calculations behind a chart (SeriesChart.tsx), apart from the drawing so that they can be tested alone.
// A time is a number here: milliseconds since 1970, which is how JavaScript counts time (Date.parse gives it).
// A bucket is one stretch of time (5 minutes, a day) whose readings the backend has turned into one mean value.

// What a plot shows: one of the named ranges (the last day, week, month or year before the newest reading), or the
// stretch of time between two moments. Those are kept as the text the From and To boxes hold, '2026-12-01T00:00',
// so that a half-typed date is not lost.
export type Choice = { range: SeriesRange } | { from: string; to: string }

// One point of a line: the start of a bucket and its value, or a null value where the line breaks
export type LinePoint = { time: number; value: number | null }

// The points a line goes through, with a break wherever the stream was silent. The backend leaves out a bucket that
// has no readings, and without the break the line would run straight across the hours the sensor was off.
// Silent means clearly longer between two buckets than usual for this stream: a stream with a reading every 10
// seconds, cut into buckets of 5, has every other bucket missing and is still one line.
export function withGaps(times: number[], values: number[], everyMs: number): LinePoint[] {
  const steps = times.slice(1).map((time, index) => time - times[index]) // the time from each bucket to the next
  const usual = Math.max(everyMs, median(steps) ?? 0) // the middle one of them, and never less than a bucket
  const points: LinePoint[] = []
  times.forEach((time, index) => {
    if (index > 0 && steps[index - 1] > usual * 1.5) points.push({ time: time - everyMs, value: null })
    points.push({ time, value: values[index] })
  })
  return points
}

// How many buckets have text: the buckets of all the states, each counted once (see SeriesStates in api/types.ts)
export function stateBuckets(states: SeriesStates | null): number {
  if (states === null) return 0
  // every run of every state in one list (flat), in order of where it begins
  const runs = states.spans.flat().sort((a, b) => a[0] - b[0])
  let count = 0
  let counted = -1 // the last bucket counted so far
  for (const [first, last] of runs) {
    if (last <= counted) continue
    count += last - Math.max(first, counted + 1) + 1
    counted = last
  }
  return count
}

// What a chart draws: the numbers of its stream as a line, its text as rows of states, or nothing
export type Kind = 'numbers' | 'states' | 'none'

// What to draw of a stream that has numbers in `numbers` buckets and the text `states`: what fills more of the
// buckets. A stream is meant to be one or the other; a few stray readings of the other kind do not change how it
// is drawn.
export function mainKind(numbers: number, states: SeriesStates | null): Kind {
  const text = stateBuckets(states)
  if (numbers === 0 && text === 0) return 'none'
  return text > numbers ? 'states' : 'numbers'
}

// One bar in the row of a state: the buckets it runs over, ends included, and whether the state is the main one there
export type StateBar = { first: number; last: number; main: boolean }

// The bars to draw for each state, in the order of names. In every bucket one state is the main one: the state the
// stream is in for most of it (see mainState). Its bar is drawn solid there, and the bars of the other states seen
// in that bucket pale. Buckets in a row that are alike are one bar.
export function stateBars(states: SeriesStates): StateBar[][] {
  // for each bucket, the row of its main state so far and the share that state has
  const top = new Map<number, { row: number; share: number }>()
  states.spans.forEach((spans, row) => {
    for (const [first, last, share] of spans) {
      for (let bucket = first; bucket <= last; bucket++) {
        const best = top.get(bucket)
        if (best === undefined || share > best.share) top.set(bucket, { row, share })
      }
    }
  })
  return states.spans.map((spans, row) => {
    const bars: StateBar[] = []
    for (const [first, last] of spans) {
      for (let bucket = first; bucket <= last; bucket++) {
        const main = top.get(bucket)?.row === row
        const bar = bars[bars.length - 1]
        if (bar !== undefined && bar.last === bucket - 1 && bar.main === main) bar.last = bucket
        else bars.push({ first: bucket, last: bucket, main })
      }
    }
    return bars
  })
}

// The buckets in which a state begins, in order and each once: where the arrow keys stop in a chart of states.
// A state begins where it has a bucket, or a share of one, and had none of the bucket before.
export function stateStops(states: SeriesStates): number[] {
  const begins: number[] = []
  for (const spans of states.spans) {
    spans.forEach(([first], index) => {
      if (index === 0 || first > spans[index - 1][1] + 1) begins.push(first)
    })
  }
  return [...new Set(begins)].sort((a, b) => a - b) // a Set keeps each number once
}

// The state a bucket counts as, by its number: the one the stream is in for most of the bucket, and '' for a
// bucket with no reading. A bucket in which the state changes has several; the readout names the one, and zooming
// in until a bucket is shorter than a state lasts shows the others. Of two with the same share it is the first by name.
export function mainState(states: SeriesStates, bucket: number): string {
  let best = { name: '', share: 0 }
  states.names.forEach((name, row) => {
    const span = states.spans[row].find(([first, last]) => first <= bucket && bucket <= last)
    if (span && span[2] > best.share) best = { name, share: span[2] }
  })
  return best.name
}

// About how wide a letter of an axis label is, and the room a label keeps around itself, in pixels. The width of
// a text cannot be known before the browser has drawn it, so the margins are sized by this estimate.
const LETTER = 6.5
const LABEL_ROOM = 12

// How wide the margin left of a plot must be for a label of this many letters
export function marginFor(letters: number): number {
  return Math.ceil(letters * LETTER + LABEL_ROOM)
}

// How many letters of a label fit in a margin this wide
export function lettersIn(margin: number): number {
  return Math.floor((margin - LABEL_ROOM) / LETTER)
}

// The name of a state as written beside its row: cut short, with three dots, when it has more letters than fit
export function laneLabel(name: string, letters: number): string {
  return name.length > letters ? `${name.slice(0, letters - 1)}…` : name
}

// Which bucket holds `time`: its place in `times` (the starts of the buckets, in order), or -1 when that bucket
// was left out
export function bucketAt(times: number[], time: number, everyMs: number): number {
  const index = bisectRight(times, time) - 1 // the last bucket that starts at or before `time`; bisect searches a sorted list fast
  return index >= 0 && time < times[index] + everyMs ? index : -1
}

// A bucket's size in words, to follow "the mean of": 300 seconds is '5 minutes', 86400 is 'one day'
export function bucketName(seconds: number): string {
  const units = [
    { size: 86400, one: 'day', many: 'days' },
    { size: 3600, one: 'hour', many: 'hours' },
    { size: 60, one: 'minute', many: 'minutes' },
    { size: 1, one: 'second', many: 'seconds' },
  ]
  // the largest unit the size is a whole number of: 7200 is 2 hours, 90 is 90 seconds
  const { size, one, many } = units.find((unit) => seconds % unit.size === 0) ?? units[units.length - 1]
  return seconds === size ? `one ${one}` : `${seconds / size} ${many}`
}

// utcFormat makes a function that writes a date in a given pattern: %H:%M is 09:30, %b %d is Dec 15
const TO_THE_SECOND = utcFormat('%H:%M:%S')
const TIME_OF_DAY = utcFormat('%H:%M')
const DAY = utcFormat('%b %d')
const MONTH = utcFormat('%b')
const YEAR = utcFormat('%Y')

// The round times to write under a chart that shows start to end, about `count` of them: round on the plant's clock
// (see clock.ts), so midnight is the plant's midnight
export function timeTicks(start: number, end: number, count: number): Date[] {
  return scaleUtc().domain([toWall(start), toWall(end)]).ticks(count).map((wall) => new Date(fromWall(wall.getTime())))
}

// The label of a tick on the time axis, on the plant's clock: the time of day (with its seconds inside a
// minute, which only a range of a few minutes has ticks for), but the date at midnight, the month on its first
// day and the year on the first of January. A day's axis then reads 18:00, 21:00, Dec 15, 03:00 and a year's reads
// Nov, Dec, 2026, Feb.
export function tickLabel(time: Date): string {
  const date = new Date(toWall(time.getTime()))
  // utcDay.floor(date) is the midnight before `date`; when that is earlier, `date` is inside a day
  if (utcMinute.floor(date) < date) return TO_THE_SECOND(date)
  if (utcDay.floor(date) < date) return TIME_OF_DAY(date)
  if (utcMonth.floor(date) < date) return DAY(date)
  if (utcYear.floor(date) < date) return MONTH(date)
  return YEAR(date)
}

// A value for the readout beside a chart's name: four digits that say something, so a mean of 0.00012346 is not
// shown as 0 (formatValue, for the tables, keeps three decimals); a large number is rounded to a whole one
export function readoutValue(value: number): string {
  const digits = Math.abs(value) >= 1000 ? { maximumFractionDigits: 0 } : { maximumSignificantDigits: 4 }
  return value.toLocaleString('en-US', digits)
}

// A time as 'YYYY-MM-DD HH:MM' in timeZone (default: the plant's clock); with its seconds when asked
export function shortTime(time: number, timeZone: string | undefined = clockZone(), seconds = false): string {
  return formatTime(new Date(time).toISOString(), timeZone).slice(0, seconds ? 19 : 16)
}

// A time as the text a date-and-time box holds (<input type="datetime-local">): '2026-12-15T09:03', to the minute,
// with no time zone: the box shows the plant's clock
export function toBoxTime(time: number, timeZone?: string): string {
  return shortTime(time, timeZone).replace(' ', 'T')
}

// The stretch of time between what the From and To boxes hold, as the start and the end the backend takes
// (ISO 8601, with the time zone). null while a box is empty, or while From is not before To.
export function windowBetween(from: string, to: string): { start: string; end: string } | null {
  const moment = (text: string) => new Date(fromWall(Date.parse(`${text}Z`))) // what was typed is a time of the plant's clock
  const start = moment(from)
  const end = moment(to)
  // an empty or unfinished box gives a date that is not a number; no comparison with it is true
  if (!(start < end)) return null
  return { start: start.toISOString(), end: end.toISOString() }
}

// The ends of the value axis for the means of a stream, its lab results, and the lowest and highest reading of each
// bucket. The extremes widen the axis by at most the height of what is there without them: one wild reading would
// otherwise press the whole line flat. What lies beyond is cut off at the edge of the plot.
export function valueDomain(values: number[], samples: LabSample[] = [], lows: number[] = [], highs: number[] = []): [low: number, high: number] {
  const [low = 0, high = 0] = extent([...values, ...samples.map((sample) => sample.value)])
  const room = high - low || Math.abs(high) || 1
  const [lowest = low] = extent(lows)
  const highest = extent(highs)[1] ?? high
  return [Math.max(Math.min(low, lowest), low - room), Math.min(Math.max(high, highest), high + room)]
}

// The lab result nearest to a time, when it is no further away than `within`; null for none
export function sampleNear(samples: LabSample[], time: number, within: number): LabSample | null {
  let best: LabSample | null = null
  for (const sample of samples) {
    const away = Math.abs(Date.parse(sample.time) - time)
    if (away <= within && (best === null || away < Math.abs(Date.parse(best.time) - time))) best = sample
  }
  return best
}
