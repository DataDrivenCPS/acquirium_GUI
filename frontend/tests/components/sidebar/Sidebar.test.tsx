import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../../src/App'
import { mockFetch } from '../../support/mockFetch'

// The three-line button in the top-left corner shows and hides a sidebar with four tabs: the operator windows
// (Acquirium GUI), the Streams page, the Dashboard and the Documentation
describe('Sidebar', () => {
  beforeEach(() => localStorage.clear()) // the dashboards are kept in the browser (see dashboards.ts)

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

  it('has the tabs Acquirium GUI, Plant trends, Streams, Dashboard and Documentation, with the GUI selected first', () => {
    open()
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Acquirium GUI', 'Plant trends', 'Streams', 'Dashboard', 'Documentation'])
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

  it('shows the Dashboard page when its tab is chosen, in place of the windows', async () => {
    const user = open()
    await user.click(screen.getByRole('tab', { name: 'Dashboard' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    const page = screen.getByRole('tabpanel', { name: 'Dashboard' })
    expect(page).toBeVisible()
    expect(within(page).getByText(/Nothing on this dashboard yet/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Query builder' })).not.toBeInTheDocument()
  })

  it('shows the Streams page when its tab is chosen, in place of the windows and the documentation', async () => {
    const user = open()
    await user.click(screen.getByRole('tab', { name: 'Streams' }))
    expect(screen.getByRole('tab', { name: 'Streams' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('heading', { level: 1, name: 'Streams' })).toBeInTheDocument()
    const page = screen.getByRole('tabpanel', { name: 'Streams' }) // the page is its tab's panel
    expect(page).toBeVisible()
    expect(page).toContainElement(screen.getByRole('region', { name: 'Streams' })) // the page's own Streams block; the GUI page's is hidden
    expect(screen.queryByRole('region', { name: 'Query builder' })).not.toBeInTheDocument() // hidden panels leave the accessibility tree
    expect(screen.queryByRole('region', { name: 'Documentation' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Acquirium GUI' }))
    expect(screen.getByRole('region', { name: 'Query builder' })).toBeVisible()
    expect(screen.queryByRole('tabpanel', { name: 'Streams' })).not.toBeInTheDocument()
  })
})
