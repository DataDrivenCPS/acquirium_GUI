import { useId, useState } from 'react'
import CollapseToggle from '../layout/CollapseToggle'
import { docContent } from './docsContent'
import { DOC_SECTIONS, type DocPage, type DocSection } from './docsIndex'
import Markdown from './Markdown'
import './DocumentationView.css'

// One page in a section's list. A page whose text is bundled is a button that opens and closes its text, shown as
// formatted text (see Markdown.tsx); any other page is only listed by its title.
function DocsPage({ page }: { page: DocPage }) {
  const [collapsed, setCollapsed] = useState(true)
  const textId = useId()
  const text = docContent(page.path)
  if (text === null) return <li>{page.title}</li>
  return (
    <li>
      <CollapseToggle label={page.title} collapsed={collapsed} controls={textId} onToggle={() => setCollapsed(!collapsed)} />
      <div id={textId} className="doc-text" hidden={collapsed}>
        <Markdown text={text} />
      </div>
    </li>
  )
}

// One section of the documentation: its title is a button that opens and closes the list of its pages
function DocsSection({ section }: { section: DocSection }) {
  const [collapsed, setCollapsed] = useState(true)
  const listId = useId() // a page-unique id, so the button can say which element it controls
  return (
    <section aria-label={section.title} className="docs-section">
      <h3>
        <CollapseToggle label={section.title} collapsed={collapsed} controls={listId} onToggle={() => setCollapsed(!collapsed)} />
      </h3>
      {/* hidden, not removed, like the windows' contents */}
      <div id={listId} hidden={collapsed}>
        <p className="muted">{section.description}</p>
        <ul>
          {section.pages.map((page) => (
            <DocsPage key={page.path} page={page} />
          ))}
        </ul>
      </div>
    </section>
  )
}

// The Documentation tab (the page's heading is the tab's name, in App.tsx): the documentation in three collapsible sections (tutorials, explanations
// and reference pages). The pages are listed by title (see docsIndex.ts); the tutorials open to show
// their text (see docsContent.ts). The other sections' pages, and the runnable walkthroughs over the example
// data, come next.
function DocumentationView() {
  return (
    <section aria-label="Documentation" className="docs-view">
      {DOC_SECTIONS.map((section) => (
        <DocsSection key={section.id} section={section} />
      ))}
    </section>
  )
}

export default DocumentationView
