import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Markdown from '../../../src/components/docs/Markdown'

const show = (text: string) => render(<Markdown text={text} />)

// Markdown is shown as formatted text: none of its marks (#, **, `, |) appear on the page
describe('Markdown', () => {
  it('shows headings as headings and paragraphs as text, without the # marks', () => {
    show('# Title\n\nSome text\nover two lines.\n\n## Part')
    expect(screen.getByRole('heading', { name: 'Title' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Part' })).toBeInTheDocument()
    expect(screen.getByText('Some text over two lines.')).toBeInTheDocument()
    expect(screen.queryByText(/#/)).not.toBeInTheDocument()
  })

  it('formats bold, italic and code inside a line', () => {
    show('A **bold** word, an *italic* one and `code`.')
    expect(screen.getByText('bold').tagName).toBe('STRONG')
    expect(screen.getByText('italic').tagName).toBe('EM')
    expect(screen.getByText('code').tagName).toBe('CODE')
    expect(screen.queryByText(/\*|`/)).not.toBeInTheDocument()
  })

  it('shows a code block as it is written, without the fences', () => {
    const { container } = show('Before\n\n```python\nimport acquirium as aq\n\nacq = aq.init()\n```\n\nAfter')
    const code = container.querySelector('pre code')!
    expect(code.textContent).toBe('import acquirium as aq\n\nacq = aq.init()')
    expect(screen.queryByText(/```/)).not.toBeInTheDocument()
    expect(screen.getByText('After')).toBeInTheDocument()
  })

  it('shows bullet and numbered lists, with nested items under theirs', () => {
    show('- one\n- two\n  - inner\n- three\n\n1. first\n2. second')
    const lists = screen.getAllByRole('list')
    expect(lists.map((list) => list.tagName)).toEqual(['UL', 'UL', 'OL'])
    expect(within(lists[0]).getAllByRole('listitem').map((item) => item.firstChild?.textContent)).toEqual(['one', 'two', 'inner', 'three'])
    expect(within(lists[1]).getByText('inner')).toBeInTheDocument()
    expect(within(lists[2]).getAllByRole('listitem')).toHaveLength(2)
  })

  it('joins a list item that wraps onto the next line', () => {
    show('- a long item that\n  carries on here\n- next')
    expect(screen.getByText('a long item that carries on here')).toBeInTheDocument()
  })

  it('shows a table with its header', () => {
    show('| Name | Unit |\n| --- | --- |\n| Flow | `m3/s` |\n| Pressure | Pa |')
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Name', 'Unit'])
    expect(screen.getAllByRole('row')).toHaveLength(3)
    expect(screen.getByRole('cell', { name: 'm3/s' })).toBeInTheDocument()
    expect(screen.queryByText(/---/)).not.toBeInTheDocument()
  })

  it('opens web links, and shows a link to another page of the documentation as plain text', () => {
    show('See [the site](https://example.com) and [querying](querying.md).')
    expect(screen.getByRole('link', { name: 'the site' })).toHaveAttribute('href', 'https://example.com')
    expect(screen.getByText('querying')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'querying' })).not.toBeInTheDocument()
  })

  it('shows a quote and a rule', () => {
    const { container } = show('> a quote\n\n---\n\nafter')
    expect(container.querySelector('blockquote')?.textContent).toBe('a quote')
    expect(container.querySelector('hr')).not.toBeNull()
  })

  it('puts nothing on the page that the text did not say: HTML in it is shown as text', () => {
    const { container } = show('<script>alert(1)</script> and <b>bold</b>')
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
    expect(container.textContent).toContain('<script>alert(1)</script>')
  })
})
