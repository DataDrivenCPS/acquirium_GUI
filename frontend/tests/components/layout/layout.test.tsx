import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import DataTable from '../../../src/components/layout/DataTable'
import PolledBody from '../../../src/components/layout/PolledBody'
import Window from '../../../src/components/layout/Window'

describe('Window', () => {
  it('shows its title and content, without a sample flag for live data', () => {
    render(<Window title="Streams" area="streams" source="live">rows here</Window>)
    expect(screen.getByRole('region', { name: 'Streams' })).toHaveTextContent('rows here')
    expect(screen.queryByText('Sample data')).not.toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('flags sample data with a badge and an explanation', () => {
    render(<Window title="Drivers" area="drivers" source="sample">rows</Window>)
    expect(screen.getByText('Sample data')).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent(/made up/)
  })

  it('uses a custom sample note when given one', () => {
    render(<Window title="Results" area="results" source="sample" sampleNote="Not your query.">rows</Window>)
    expect(screen.getByRole('note')).toHaveTextContent('Not your query.')
  })

  it('collapses to its title bar and expands again when the title is clicked', async () => {
    render(<Window title="Streams" area="streams" source="sample">rows here</Window>)
    const toggle = screen.getByRole('button', { name: 'Streams' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('rows here')).not.toBeVisible()
    expect(screen.getByText('rows here')).toBeInTheDocument() // hidden, not removed, so its state survives
    expect(screen.getByRole('note', { hidden: true })).not.toBeVisible()
    expect(screen.getByText('Sample data')).toBeVisible() // still flagged while collapsed

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('rows here')).toBeVisible()
  })

  it('keeps its title-bar actions while collapsed', async () => {
    render(<Window title="Query builder" area="builder" actions={<button type="button">Run</button>}>steps</Window>)
    await userEvent.click(screen.getByRole('button', { name: 'Query builder' }))
    expect(screen.getByRole('button', { name: 'Run' })).toBeVisible()
  })
})

describe('DataTable', () => {
  const columns = [
    { header: 'Name', cell: (row: { name: string; n: number }) => row.name },
    { header: 'N', cell: (row: { name: string; n: number }) => row.n, numeric: true },
  ]

  it('renders a header and one row per item', () => {
    render(<DataTable columns={columns} rows={[{ name: 'a', n: 1 }, { name: 'b', n: 2 }]} rowKey={(r) => r.name} empty="none" />)
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Name', 'N'])
    expect(screen.getAllByRole('row')).toHaveLength(3) // header row + 2
    expect(screen.getByRole('cell', { name: '2' })).toHaveClass('numeric')
  })

  it('puts a heading over the columns that share a group, and a column with none across both header rows', () => {
    const cell = (row: { name: string; n: number }) => row.name
    const grouped = [
      { header: 'Time', cell },
      { header: 'Flow', group: 'Pump 1', cell },
      { header: 'TDS', group: 'Pump 1', cell },
      { header: 'Flow', group: 'Pump 2', cell },
    ]
    render(<DataTable columns={grouped} rows={[{ name: 'a', n: 1 }]} rowKey={(r) => r.name} empty="none" />)
    expect(screen.getByRole('columnheader', { name: 'Pump 1' })).toHaveAttribute('colspan', '2')
    expect(screen.getByRole('columnheader', { name: 'Pump 2' })).toHaveAttribute('colspan', '1')
    expect(screen.getByRole('columnheader', { name: 'Time' })).toHaveAttribute('rowspan', '2')
    expect(screen.getAllByRole('columnheader', { name: 'Flow' })).toHaveLength(2) // the same header under two groups is fine
    // the side lines of a group run down its columns, so the rows are separated by group too
    const [row] = screen.getAllByRole('row').slice(-1)
    expect(within(row).getAllByRole('cell').map((cell) => cell.className)).toEqual(['', 'group-first', 'group-last', 'group-first group-last'])
    expect(screen.getAllByRole('row')).toHaveLength(3) // group row, column row, one data row
  })

  it('shows the empty message instead of an empty table', () => {
    render(<DataTable columns={columns} rows={[]} rowKey={(r) => r.name} empty="Nothing here." />)
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByText('Nothing here.')).toBeInTheDocument()
  })
})

describe('DataTable row selection', () => {
  type Row = { name: string }
  const columns = [{ header: 'Name', cell: (row: Row) => row.name }]
  const rows = [{ name: 'a' }, { name: 'b' }]

  it('has plain rows unless it is given a click handler', () => {
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.name} empty="none" />)
    const row = screen.getByRole('row', { name: 'a' })
    expect(row).not.toHaveAttribute('aria-selected')
    expect(row).not.toHaveAttribute('tabindex')
  })

  it('reports the clicked row, with the event so the caller can read modifier keys', async () => {
    const clicked: [Row, boolean][] = []
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.name} empty="none" onRowClick={(row, event) => clicked.push([row, event.ctrlKey])} />)
    const user = userEvent.setup() // one instance, so a held key stays held for the next click
    await user.click(screen.getByRole('row', { name: 'b' }))
    await user.keyboard('{Control>}')
    await user.click(screen.getByRole('row', { name: 'a' }))
    expect(clicked).toEqual([[{ name: 'b' }, false], [{ name: 'a' }, true]])
  })

  it('marks the selected rows, and only those', () => {
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.name} empty="none" selected={(r) => r.name === 'b'} onRowClick={() => {}} />)
    expect(screen.getByRole('row', { name: 'a' })).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByRole('row', { name: 'b' })).toHaveAttribute('aria-selected', 'true')
  })

  it('can be used from the keyboard: a row takes focus, and Enter or Space clicks it', async () => {
    const clicked: string[] = []
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.name} empty="none" onRowClick={(row) => clicked.push(row.name)} />)
    await userEvent.tab()
    expect(screen.getByRole('row', { name: 'a' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await userEvent.tab()
    await userEvent.keyboard(' ')
    expect(clicked).toEqual(['a', 'b'])
  })
})

describe('PolledBody', () => {
  it('shows a loading line, a starting line, an unreachable line, or the rendered data', () => {
    const { rerender } = render(<PolledBody result={{ state: 'checking' }}>{() => 'data'}</PolledBody>)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    rerender(<PolledBody result={{ state: 'starting' }}>{() => 'data'}</PolledBody>)
    expect(screen.getByText('Waiting for the backend to start…')).toBeInTheDocument()
    rerender(<PolledBody result={{ state: 'unreachable' }}>{() => 'data'}</PolledBody>)
    expect(screen.getByText(/Backend unreachable/)).toBeInTheDocument()
    rerender(<PolledBody result={{ state: 'ok', data: 7 }}>{(n) => `got ${n}`}</PolledBody>)
    expect(screen.getByText('got 7')).toBeInTheDocument()
  })
})
