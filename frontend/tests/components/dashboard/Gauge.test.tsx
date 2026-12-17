import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import Gauge from '../../../src/components/dashboard/Gauge'

// One gauge: the newest reading of a stream on a dial, between the lowest and the highest value of a stretch of time
describe('Gauge', () => {
  const show = (props: Partial<Parameters<typeof Gauge>[0]> = {}) =>
    render(<Gauge title="Inlet TOC" detail="Feed pipe" unit="PPM" value={7.5} time="2026-12-15T16:03:14+00:00" scale={{ low: 5, high: 15 }} pending={false} {...props} />)
  const figure = () => within(screen.getByRole('figure', { name: 'Inlet TOC' }))

  it('is a meter named after its stream, with its newest value and the ends of its scale', () => {
    show()
    const meter = screen.getByRole('meter', { name: 'Inlet TOC' })
    expect(meter).toHaveAttribute('aria-valuenow', '7.5')
    expect(meter).toHaveAttribute('aria-valuemin', '5')
    expect(meter).toHaveAttribute('aria-valuemax', '15')
    expect(meter).toHaveAttribute('aria-valuetext', '7.5 PPM')
  })

  it('writes out the value with its unit, the ends of the scale, where the stream sits and when it was read', () => {
    show()
    for (const text of ['7.5', 'PPM', '5', '15', 'Feed pipe']) expect(figure().getByText(text)).toBeInTheDocument()
    expect(figure().getByText(/^\d{4}-\d\d-\d\d \d\d:\d\d$/)).toBeInTheDocument()
  })

  it('fills its arc as far as the value is along the scale: all of it at the high end, none at the low end', () => {
    const track = (container: HTMLElement) => container.querySelector('.gauge-track')!.getAttribute('d')
    const fill = (container: HTMLElement) => container.querySelector('.gauge-fill')?.getAttribute('d')
    const quarter = show().container
    expect(fill(quarter)).toBeTruthy()
    expect(fill(quarter)).not.toBe(track(quarter))
    const full = show({ title: 'Full', value: 15 }).container
    expect(fill(full)).toBe(track(full))
    const none = show({ title: 'None', value: 5 }).container
    expect(fill(none)).toBeUndefined()
  })

  it('draws its track alone on a scale with no length, and while there is no scale', () => {
    const flat = show({ value: 7, scale: { low: 7, high: 7 } }).container
    expect(flat.querySelector('.gauge-track')).toBeInTheDocument()
    expect(flat.querySelector('.gauge-fill')).not.toBeInTheDocument()
    const bare = show({ title: 'Bare', scale: null }).container
    expect(bare.querySelector('.gauge-track')).toBeInTheDocument()
    expect(bare.querySelector('.gauge-fill')).not.toBeInTheDocument()
    expect(screen.getByRole('meter', { name: 'Bare' })).not.toHaveAttribute('aria-valuemin')
  })

  it('shows a text reading as its state, with what follows the bar under it, and no dial', () => {
    show({ value: 'Run | Time Remaining: 00:29:45', unit: '' })
    expect(figure().getByText('Run')).toBeInTheDocument()
    expect(figure().getByText('Time Remaining: 00:29:45')).toBeInTheDocument()
    expect(screen.queryByRole('meter')).not.toBeInTheDocument()
  })

  it('says so when the stream has no reading, and waits while the readings are still being read', () => {
    show({ value: null, time: null })
    expect(figure().getByText('No reading')).toBeInTheDocument()
    show({ title: 'Pending', value: null, time: null, pending: true })
    expect(within(screen.getByRole('figure', { name: 'Pending' })).queryByText('No reading')).not.toBeInTheDocument()
  })

  describe('limits', () => {
    const limited = (props: Partial<Parameters<typeof Gauge>[0]> = {}) => {
      const onLimits = vi.fn()
      show({ onLimits, ...props })
      return { onLimits, user: userEvent.setup() }
    }
    const low = () => figure().getByRole('spinbutton', { name: 'Low limit of Inlet TOC' })
    const high = () => figure().getByRole('spinbutton', { name: 'High limit of Inlet TOC' })

    it('are not offered unless the gauge is told what to do with them', () => {
      show()
      expect(figure().queryByRole('button', { name: 'Limits of Inlet TOC' })).not.toBeInTheDocument()
    })

    it('are two boxes behind a button, holding the limits that are set', async () => {
      const { user } = limited({ limits: { high: 20 }, scale: { low: 5, high: 20 } })
      expect(figure().queryByRole('spinbutton')).not.toBeInTheDocument()
      await user.click(figure().getByRole('button', { name: 'Limits of Inlet TOC' }))
      expect(low()).toHaveValue(null) // not set: the low end goes by where the stream has been
      expect(high()).toHaveValue(20)
    })

    it('hands over the limits typed, and closes the boxes', async () => {
      const { onLimits, user } = limited()
      await user.click(figure().getByRole('button', { name: 'Limits of Inlet TOC' }))
      await user.type(low(), '0')
      await user.type(high(), '150{Enter}')
      expect(onLimits).toHaveBeenCalledWith({ low: 0, high: 150 })
      expect(figure().queryByRole('spinbutton')).not.toBeInTheDocument()
    })

    it('hands over one limit, or none, when a box is left empty', async () => {
      const { onLimits, user } = limited({ limits: { low: 0, high: 20 }, scale: { low: 0, high: 20 } })
      await user.click(figure().getByRole('button', { name: 'Limits of Inlet TOC' }))
      await user.clear(low())
      await user.click(figure().getByRole('button', { name: 'Set' }))
      expect(onLimits).toHaveBeenLastCalledWith({ high: 20 })
      await user.click(figure().getByRole('button', { name: 'Limits of Inlet TOC' })) // open again, on the limits it was given
      await user.clear(low())
      await user.clear(high())
      await user.click(figure().getByRole('button', { name: 'Set' }))
      expect(onLimits).toHaveBeenLastCalledWith({})
    })

    it('closes the boxes with nothing set on Escape', async () => {
      const { onLimits, user } = limited()
      await user.click(figure().getByRole('button', { name: 'Limits of Inlet TOC' }))
      await user.type(high(), '150{Escape}')
      expect(figure().queryByRole('spinbutton')).not.toBeInTheDocument()
      expect(onLimits).not.toHaveBeenCalled()
      expect(figure().getByRole('button', { name: 'Limits of Inlet TOC' })).toBeInTheDocument()
    })

    it('does not take a low limit that is not under the high one', async () => {
      const { onLimits, user } = limited()
      await user.click(figure().getByRole('button', { name: 'Limits of Inlet TOC' }))
      await user.type(low(), '50')
      await user.type(high(), '20{Enter}')
      expect(figure().getByRole('button', { name: 'Set' })).toBeDisabled()
      expect(onLimits).not.toHaveBeenCalled()
    })

    it('says so when the reading is past a limit that is set', () => {
      show({ value: 160, limits: { low: 0, high: 150 }, scale: { low: 0, high: 150 } })
      expect(figure().getByText('above the high limit')).toBeInTheDocument()
      show({ title: 'Low', value: -2, limits: { low: 0 }, scale: { low: 0, high: 150 } })
      expect(within(screen.getByRole('figure', { name: 'Low' })).getByText('below the low limit')).toBeInTheDocument()
      show({ title: 'Fine', value: 160, scale: { low: 0, high: 160 } })
      expect(within(screen.getByRole('figure', { name: 'Fine' })).queryByText(/limit$/)).not.toBeInTheDocument()
    })

    it('are not offered for a reading that is text', () => {
      limited({ value: 'ON', unit: '' })
      expect(figure().queryByRole('button', { name: 'Limits of Inlet TOC' })).not.toBeInTheDocument()
    })
  })

  it('has a button to take it off when it is told what to do then', async () => {
    const onRemove = vi.fn()
    show({ onRemove })
    await userEvent.click(figure().getByRole('button', { name: 'Remove the gauge of Inlet TOC' }))
    expect(onRemove).toHaveBeenCalled()
    show({ title: 'Fixed' })
    expect(within(screen.getByRole('figure', { name: 'Fixed' })).queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument()
  })
})
