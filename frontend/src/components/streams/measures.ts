import type { Stream } from '../../api/types'
import { localName } from '../../format'

// What a stream measures, as one group to pick it by. The plant model says it in two places: the substance (organic
// carbon, ozone), when the stream measures how much of something is in the water, and the quantity kind (pressure,
// turbidity). A TOC sensor's quantity kind is only 'AmountOfSubstanceFraction', which ozone in ppm has too, so the
// substance comes first: every TOC stream is in one group, and so is every ozone stream, whatever its unit.

// The short names people say, by the name at the end of the model's identifier. To name another group, add it here;
// a group that is not listed reads as the model's own name (see measureName).
const SHORT_NAMES: Record<string, string> = {
  'Constituent-OrganicCarbon': 'TOC',
  'Constituent-InorganicCarbon': 'TIC',
  Acidity: 'pH',
}

// The group a stream is in: the identifier of its substance, else of its quantity kind; null when it has neither
export function measureOf(stream: Stream): string | null {
  return stream.substance ?? stream.quantity_kind
}

// How a group reads: its short name, or the model's name as words. A substance is named 'Kind-Name'
// ('Disinfectant-Ozone'), and only the name is kept: 'watr:Constituent-DissolvedOxygen' reads 'Dissolved oxygen'.
export function measureName(measure: string): string {
  const name = localName(measure)
  if (name in SHORT_NAMES) return SHORT_NAMES[name]
  const words = name
    .slice(name.lastIndexOf('-') + 1)
    .replace(/([a-z])([A-Z])/g, '$1 $2') // a space wherever a capital follows a small letter
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
