import { useId, useState, type ReactNode } from 'react'
import CollapseToggle from '../layout/CollapseToggle'
import { TUTORIAL_VIDEOS, WIKI_URL } from './docsIndex'
import VideoCard from './VideoCard'
import './DocumentationView.css'

// A section of the page: its title is a button that opens and closes what is under it
function DocsSection({ title, children }: { title: string; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false) // both sections hold little, so they start open
  const bodyId = useId() // a page-unique id, so the button can say which element it controls
  return (
    <section aria-label={title} className="docs-section">
      <h3>
        <CollapseToggle label={title} collapsed={collapsed} controls={bodyId} onToggle={() => setCollapsed(!collapsed)} />
      </h3>
      {/* hidden, not removed, like the windows' contents, so a video keeps its place while the section is closed */}
      <div id={bodyId} hidden={collapsed}>
        {children}
      </div>
    </section>
  )
}

// The Documentation tab (the page's heading is the tab's name, in App.tsx): the tutorial videos, right under
// Tutorials, and under Reference a link to the wiki (see docsIndex.ts to change either).
function DocumentationView() {
  return (
    <section aria-label="Documentation" className="docs-view">
      <DocsSection title="Tutorials">
        {TUTORIAL_VIDEOS.length === 0 ? (
          <p className="muted">Tutorial videos will appear here.</p>
        ) : (
          TUTORIAL_VIDEOS.map((video) => <VideoCard key={video.src} video={video} />)
        )}
      </DocsSection>
      <DocsSection title="Reference">
        <p>
          View the{' '}
          <a href={WIKI_URL} target="_blank" rel="noreferrer">
            wiki
          </a>{' '}
          for reference pages
        </p>
      </DocsSection>
    </section>
  )
}

export default DocumentationView
