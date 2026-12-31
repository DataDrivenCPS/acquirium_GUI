// The clock the page shows times in. Readings are stored with a time zone, but a plant's control system often writes
// the time of its own clock and leaves the zone out; the site profile then says which zone makes the page show what
// that clock said (GET /api/site). Without one, times are in this computer's time zone.
//
// d3 and the browser can only write times in this computer's zone or in UTC. So for any other zone a time is moved
// to its "wall time": the moment at which a clock in UTC shows what the plant's clock shows. Wall times are only for
// writing and for choosing round ticks; everything else keeps the real time.

let zone: string | undefined // an IANA name such as 'America/Denver'; undefined for this computer's zone
let name = 'local time'

export function setClock(timeZone: string | null, clockName: string) {
  zone = timeZone ?? undefined
  name = timeZone === null ? 'local time' : clockName || timeZone
}

export const clockZone = () => zone
export const clockName = () => name

// How far the clock is ahead of UTC at a moment, in milliseconds
function ahead(time: number): number {
  if (zone === 'UTC') return 0
  if (zone === undefined) return -new Date(time).getTimezoneOffset() * 60_000
  // sv-SE writes '2026-12-15 09:03:14', which reads back as a time in UTC once it says so
  const wall = Date.parse(`${new Date(time).toLocaleString('sv-SE', { timeZone: zone }).replace(' ', 'T')}Z`)
  return wall - Math.floor(time / 1000) * 1000
}

export const toWall = (time: number) => time + ahead(time)

// The moment at which the plant's clock shows a wall time. The offset is looked up twice, because near a change to
// or from summer time the first guess can be on the wrong side of it.
export function fromWall(wall: number): number {
  const guess = wall - ahead(wall)
  return wall - ahead(guess)
}
