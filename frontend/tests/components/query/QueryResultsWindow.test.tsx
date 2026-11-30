import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { QueryResult } from '../../../src/api/types'
import { DEFAULT_OPTIONS } from '../../../src/components/query/options'
import QueryResultsWindow from '../../../src/components/query/QueryResultsWindow'

const result: QueryResult = {
  source: 'live',
  columns: ['data', 'data.quantity_kind', 'data.unit'],
  rows: [
    ['wbs:p1', 'quantitykind:Pressure', 'unit:BAR'],
    ['wbs:p2', 'quantitykind:DimensionlessRatio', 'unit:UNITLESS'],
    ['wbs:p3', null, null],
  ],
  total_rows: 3,
  truncated: false,
}

// The window shows a metadata table as run with the default options; the rest of its props are not used here
const show = (canViewReadings = true) =>
  render(
    <QueryResultsWindow
      result={result}
      ran={DEFAULT_OPTIONS}
      options={DEFAULT_OPTIONS}
      onOptionsChange={vi.fn()}
      onApply={vi.fn()}
      canApply
      onViewReadings={vi.fn()}
      canViewReadings={canViewReadings}
      onBackToMetadata={vi.fn()}
    />,
  )

describe('QueryResultsWindow', () => {
  it('shows units and quantity kinds without namespaces, with the full name as alt text', () => {
    show()
    expect(screen.getByTitle('quantitykind:Pressure')).toHaveTextContent('Pressure')
    expect(screen.getByTitle('unit:BAR')).toHaveTextContent('BAR')
    expect(screen.queryByText('unit:BAR')).not.toBeInTheDocument()
  })

  it('shows unitless units as unitless', () => {
    show()
    expect(screen.getByTitle('unit:UNITLESS')).toHaveTextContent('unitless')
  })

  it('shows a dash for a missing unit', () => {
    show()
    expect(screen.getAllByRole('cell', { name: '—' })).toHaveLength(2)
  })

  it('disables View readings, and says why, when there are no measurements', () => {
    show(false)
    const button = screen.getByRole('button', { name: 'View readings' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('title', 'Add a measurements step to see readings')
  })

  it('enables View readings when there are measurements', () => {
    show(true)
    expect(screen.getByRole('button', { name: 'View readings' })).toBeEnabled()
  })
})
