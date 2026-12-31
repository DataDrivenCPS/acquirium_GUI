import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import EventTrack from '../../../src/components/trends/EventTrack'
import { OUTAGE } from '../../support/site'

describe('EventTrack', () => {
  it('leaves out what happened outside of the stretch of time that is shown', () => {
    const at = (time: string) => Date.parse(`2026-09-01T${time}:00Z`)
    const place = { period: { start: at('09:00'), end: at('11:00') }, left: 50, right: 10 } as unknown as Parameters<typeof EventTrack>[0]['place']
    const later = { ...OUTAGE, id: 'later', label: 'Flood', rule: 'flood', start: '2026-09-01T20:00:00+00:00', end: '2026-09-01T21:00:00+00:00' }
    const notes = [{ time: '2026-09-01T10:15:00+00:00', text: 'in' }, { time: '2026-09-01T12:00:00+00:00', text: 'out' }]
    render(<EventTrack place={place} events={[OUTAGE, later]} notes={notes} chosen={null} onChoose={vi.fn()} onNote={vi.fn()} />)
    expect(screen.getAllByRole('button').map((one) => one.title.split('\n')[1])).toEqual(['Power: BATTERY', 'in'])
    expect(screen.queryByText('Flood')).not.toBeInTheDocument()
  })
})
