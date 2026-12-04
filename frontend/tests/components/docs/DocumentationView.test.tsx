import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { docContent, pageText } from '../../../src/components/docs/docsContent'
import { DOC_SECTIONS } from '../../../src/components/docs/docsIndex'
import DocumentationView from '../../../src/components/docs/DocumentationView'

describe('DocumentationView', () => {
  it('has three sections: tutorials, explanations and reference pages', () => {
    render(<DocumentationView />)
    const sections = screen.getAllByRole('region').filter((region) => region.getAttribute('aria-label') !== 'Documentation')
    expect(sections.map((section) => section.getAttribute('aria-label'))).toEqual(['Tutorials', 'Explanations', 'Reference pages'])
  })

  it('starts with every section closed, and a section opens and closes with its title', async () => {
    render(<DocumentationView />)
    const tutorials = screen.getByRole('region', { name: 'Tutorials' })
    const toggle = within(tutorials).getByRole('button', { name: /Tutorials/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(tutorials).getAllByText('Getting around the GUI')[0]).not.toBeVisible()

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(within(tutorials).getAllByText('Getting around the GUI')[0]).toBeVisible()
    expect(within(screen.getByRole('region', { name: 'Explanations' })).getByText('The query model')).not.toBeVisible() // other sections stay closed

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(tutorials).getAllByText('Getting around the GUI')[0]).not.toBeVisible()
  })

  it('lists the pages of each section by title', async () => {
    render(<DocumentationView />)
    for (const section of DOC_SECTIONS) {
      const region = screen.getByRole('region', { name: section.title })
      await userEvent.click(within(region).getByRole('button', { name: new RegExp(section.title) }))
      // each list item is a page: a tutorial's is a button with its title, another page's is the title itself
      const items = within(region).getAllByRole('listitem')
      expect(items.map((item) => (within(item).queryByRole('button')?.textContent ?? item.textContent ?? '').replace(/^[▸▾]\s*/, '').trim())).toEqual(
        section.pages.map((page) => page.title),
      )
      for (const item of items) expect(item).toBeVisible()
    }
  })

  it('shows a tutorial as formatted text, not as markdown (a table and headings, no marks)', async () => {
    render(<DocumentationView />)
    const tutorials = screen.getByRole('region', { name: 'Tutorials' })
    await userEvent.click(within(tutorials).getByRole('button', { name: /Tutorials/ }))
    await userEvent.click(within(tutorials).getByRole('button', { name: /Look at readings and shape them/ }))
    const page = within(tutorials).getByRole('button', { name: /Look at readings and shape them/ }).closest('li')!
    expect(within(page).getAllByRole('heading').length).toBeGreaterThan(0)
    expect(page.textContent).not.toContain('```')
  })

  it('opens a tutorial to show its text, and closes it again', async () => {
    render(<DocumentationView />)
    const tutorials = screen.getByRole('region', { name: 'Tutorials' })
    await userEvent.click(within(tutorials).getByRole('button', { name: /Tutorials/ }))
    const page = within(tutorials).getByRole('button', { name: /Getting around the GUI/ })
    const text = () => within(page.closest('li')!).getByText(/Click a window's title/)
    expect(page).toHaveAttribute('aria-expanded', 'false')
    expect(text()).not.toBeVisible()
    await userEvent.click(page)
    expect(page).toHaveAttribute('aria-expanded', 'true')
    expect(text()).toBeVisible()
    await userEvent.click(page)
    expect(text()).not.toBeVisible()
  })

  it('shows the pages of the other sections by title only', async () => {
    render(<DocumentationView />)
    const explanations = screen.getByRole('region', { name: 'Explanations' })
    await userEvent.click(within(explanations).getByRole('button', { name: /Explanations/ }))
    expect(within(explanations).queryByRole('button', { name: /The query model/ })).not.toBeInTheDocument()
    expect(within(explanations).getByText('The query model')).toBeVisible()
  })
})

describe('docsContent', () => {
  it('drops the front matter and the authors comments from a page', () => {
    expect(pageText('---\ntitle: A page\n---\n\n<!-- TODO: intro -->\n\nSome text.\n')).toBe('Some text.')
    // a checkout with core.autocrlf has Windows line endings in the .md files
    expect(pageText('---\r\ntitle: A page\r\n---\r\n\r\n<!-- TODO: intro -->\r\n\r\nSome text.\r\n')).toBe('Some text.')
  })

  it('has the text of every tutorial, and none for a page that is not bundled', () => {
    const tutorials = DOC_SECTIONS.find((section) => section.id === 'tutorials')!
    for (const page of tutorials.pages) expect(docContent(page.path), page.path).toBeTruthy()
    expect(docContent('explanation/query-model.md')).toBeNull()
    expect(docContent('tutorials/getting-around.md')).not.toContain('title:')
  })
})

describe('docsIndex', () => {
  it('names each page once, under the folder of its section', () => {
    const paths = DOC_SECTIONS.flatMap((section) => section.pages.map((page) => page.path))
    expect(new Set(paths).size).toBe(paths.length)
    for (const section of DOC_SECTIONS) for (const page of section.pages) expect(page.path.startsWith(`${section.id}/`)).toBe(true)
  })
})
