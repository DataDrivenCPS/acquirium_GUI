import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../../src/App'
import { mockFetch } from '../../support/mockFetch'

// The three-line button in the top-left corner shows and hides a sidebar with two tabs: the operator windows
// (Acquirium GUI) and the Documentation
describe('Sidebar', () => {
  const open = () => {
    mockFetch({})
    render(<App />)
    return userEvent.setup()
  }

  it('has a menu button that shows and hides the sidebar', async () => {
    const user = open()
    const button = screen.getByRole('button', { name: 'Menu' })
    // a hidden element has no accessible name, so the menu is found by the id the button controls
    const menu = () => document.getElementById(button.getAttribute('aria-controls')!)!
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(menu()).toBeVisible()
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBe(menu())
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(menu()).not.toBeVisible()
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(menu()).toBeVisible()
  })

  it('has the tabs Acquirium GUI and Documentation, with the GUI selected first', () => {
    open()
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Acquirium GUI', 'Documentation'])
    expect(screen.getByRole('tab', { name: 'Acquirium GUI' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'Streams' })).toBeVisible()
  })

  it('names the page after the selected tab', async () => {
    const user = open()
    expect(screen.getByRole('heading', { level: 1, name: 'Acquirium GUI' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Documentation' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Documentation' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Acquirium GUI' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Acquirium GUI' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Acquirium GUI' })).toBeInTheDocument()
  })

  it('shows the documentation when its tab is chosen and brings the GUI back with its windows', async () => {
    const user = open()
    await user.click(screen.getByRole('tab', { name: 'Documentation' }))
    expect(screen.getByRole('tab', { name: 'Documentation' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'Documentation' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Streams' })).not.toBeInTheDocument() // hidden panels leave the accessibility tree
    await user.click(screen.getByRole('tab', { name: 'Acquirium GUI' }))
    expect(screen.getByRole('region', { name: 'Streams' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Documentation' })).not.toBeInTheDocument()
  })
})
