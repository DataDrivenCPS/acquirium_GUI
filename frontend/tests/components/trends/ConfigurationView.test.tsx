import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigurationChange, ConfigurationResponse } from '../../../src/api/types'
import { setClock } from '../../../src/clock'
import ConfigurationView from '../../../src/components/trends/ConfigurationView'
import EventPeek from '../../../src/components/trends/EventPeek'
import EventTrack from '../../../src/components/trends/EventTrack'

const LAMPS: ConfigurationChange = {
  id: 'change@1', time: '2026-09-02T12:00:00+00:00', until: '2026-09-02T12:03:00+00:00',
  items: [{ label: 'UV', kind: 'part', from: '1, 2', to: '1, 3', points: ['lamp-1', 'lamp-2', 'lamp-3'] }],
  notes: [{ time: '2026-09-02T12:04:00+00:00', text: 'turning on UV3 instead' }],
}
const STOP: ConfigurationChange = {
  id: 'change@2', time: '2026-09-03T08:00:00+00:00', until: '2026-09-03T08:00:00+00:00',
  items: [{ label: 'Ozone', kind: 'part', from: '50 %', to: 'off', points: ['ozone'] }, { label: 'Set UF flow', kind: 'setting', from: '5 GPM', to: '4.5 GPM', points: ['set'] }],
  notes: [],
}
const ANSWER: ConfigurationResponse = {
  start: '2026-09-01T00:00:00+00:00', end: '2026-09-05T00:00:00+00:00',
  parts: [
    { label: 'Ozone', rows: [{ label: 'Ozone', point: 'ozone', spans: [{ start: '2026-09-01T00:00:00+00:00', end: '2026-09-03T08:00:00+00:00', text: '50 %' }] }] },
    { label: 'UV', rows: [{ label: 'UV 1', point: 'lamp-1', spans: [{ start: '2026-09-01T00:00:00+00:00', end: '2026-09-05T00:00:00+00:00', text: null }] }, { label: 'UV 2', point: 'lamp-2', spans: [] }] },
  ],
  gaps: [{ start: '2026-09-04T00:00:00+00:00', end: '2026-09-04T06:00:00+00:00' }],
  changes: [LAMPS, STOP],
}
const SPAN = { start: '2026-09-01T00:00:00.000Z', end: '2026-09-05T00:00:00.000Z' }
const show = (answer = ANSWER, chosen: string | null = null) => {
  const [onChoose, onPlot] = [vi.fn(), vi.fn()]
  render(<ConfigurationView span={SPAN} onSpan={vi.fn()} configuration={{ state: 'ok', data: answer, asked: JSON.stringify(SPAN) }} chosen={chosen} onChoose={onChoose} onPlot={onPlot} />)
  return { user: userEvent.setup(), onChoose, onPlot }
}

describe('the Configuration page', () => {
  beforeEach(() => setClock('UTC', 'Plant clock'))
  afterEach(() => setClock(null, ''))

  it('has a row for each unit with a bar while it was in use, its level, and the time without data', () => {
    show()
    const chart = within(screen.getByRole('group', { name: 'What was in use' }))
    expect(chart.getAllByRole('img').map((bar) => bar.getAttribute('aria-label'))).toEqual([
      'Ozone in use at 50 %, 2026-09-01 00:00 to 2026-09-03 08:00 (2 d 8 h)',
      'UV 1 in use, 2026-09-01 00:00 to 2026-09-05 00:00 (4 d)',
    ])
    expect(chart.getByText('UV 2')).toBeInTheDocument() // never in use, and that shows
    expect(chart.getByText('50 %')).toBeInTheDocument()
    expect(chart.getByTitle('Nothing recorded, 2026-09-04 00:00 to 2026-09-04 06:00 (6 h)')).toBeInTheDocument()
  })

  it('lists the changes, newest first, beside what the newest changed', () => {
    show()
    const rows = within(screen.getByRole('region', { name: 'Changes' })).getAllByRole('row').slice(1)
    expect(rows.map((row) => row.textContent)).toEqual(['2026-09-03 08:00Ozone: 50 % → offSet UF flow: 5 GPM → 4.5 GPM', '2026-09-02 12:00UV: 1, 2 → 1, 3'])
    expect(rows[0]).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'Change of 2026-09-03 08:00' })).toHaveTextContent('Nothing around that time.')
  })

  it('shows the change that is chosen in the list or on the chart with its notes, and plots its signals from a day before to a day after', async () => {
    const { user, onChoose, onPlot } = show(ANSWER, 'change@1')
    const details = screen.getByRole('region', { name: 'Change of 2026-09-02 12:00' })
    expect(details).toHaveTextContent('2026-09-02 12:04 turning on UV3 instead')
    await user.click(within(details).getByRole('button', { name: 'Show on the plot' }))
    expect(onPlot).toHaveBeenCalledWith(['lamp-1', 'lamp-2', 'lamp-3'], [Date.UTC(2026, 8, 1, 12), Date.UTC(2026, 8, 3, 12, 3)])
    await user.click(screen.getByRole('button', { name: 'Change, 2026-09-03 08:00' }))
    expect(onChoose).toHaveBeenLastCalledWith('change@2')
    await user.click(screen.getByRole('row', { name: /2026-09-02 12:00/ }))
    expect(onChoose).toHaveBeenLastCalledWith('change@1')
  })

  it('says so when nothing was changed', () => {
    show({ ...ANSWER, changes: [] })
    expect(screen.getByText('Nothing was changed in this range.')).toBeInTheDocument()
  })

  it('has its changes in the track over the plot as well, each with a way to its details', async () => {
    const place = { period: { start: Date.parse(SPAN.start), end: Date.parse(SPAN.end) }, left: 50, right: 10 } as unknown as Parameters<typeof EventTrack>[0]['place']
    const [onChange, onDetails] = [vi.fn(), vi.fn()]
    render(
      <>
        <EventTrack place={place} events={[]} notes={[]} changes={ANSWER.changes} chosen={null} onChoose={vi.fn()} onNote={vi.fn()} onChange={onChange} />
        <EventPeek looked={LAMPS} onZoom={vi.fn()} onDetails={onDetails} onClose={vi.fn()} />
      </>,
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Change, 2026-09-02 12:00' }))
    expect(onChange).toHaveBeenCalledWith(LAMPS)
    expect(screen.getByRole('region', { name: 'Change of the configuration' })).toHaveTextContent('2026-09-02 12:00 UV: 1, 2 → 1, 3')
    await user.click(screen.getByRole('button', { name: 'Details' }))
    expect(onDetails).toHaveBeenCalledWith(LAMPS)
  })
})
