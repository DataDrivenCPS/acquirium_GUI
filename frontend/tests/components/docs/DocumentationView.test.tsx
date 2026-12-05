import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import DocumentationView from '../../../src/components/docs/DocumentationView'
import { TUTORIAL_VIDEOS, WIKI_URL } from '../../../src/components/docs/docsIndex'
import VideoCard from '../../../src/components/docs/VideoCard'
import { videoSource } from '../../../src/components/docs/video'

describe('DocumentationView', () => {
  it('has two sections, Tutorials and Reference, both open', () => {
    render(<DocumentationView />)
    const sections = screen.getAllByRole('region').filter((region) => region.getAttribute('aria-label') !== 'Documentation')
    expect(sections.map((section) => section.getAttribute('aria-label'))).toEqual(['Tutorials', 'Reference'])
    for (const name of ['Tutorials', 'Reference']) {
      expect(within(screen.getByRole('region', { name })).getByRole('button', { name: new RegExp(name) })).toHaveAttribute('aria-expanded', 'true')
    }
  })

  it('shows a card for every tutorial video', () => {
    render(<DocumentationView />)
    const tutorials = within(screen.getByRole('region', { name: 'Tutorials' }))
    for (const video of TUTORIAL_VIDEOS) {
      expect(tutorials.getByRole('heading', { name: video.title })).toBeVisible()
    }
  })

  it('links the wiki under Reference, opening in a new tab', () => {
    render(<DocumentationView />)
    const link = within(screen.getByRole('region', { name: 'Reference' })).getByRole('link', { name: 'wiki' })
    expect(link).toHaveAttribute('href', WIKI_URL)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', expect.stringContaining('noreferrer'))
  })

  it('closes and opens a section with its title', async () => {
    render(<DocumentationView />)
    const reference = screen.getByRole('region', { name: 'Reference' })
    const toggle = within(reference).getByRole('button', { name: /Reference/ })
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(reference).getByRole('link', { name: 'wiki', hidden: true })).not.toBeVisible()
    await userEvent.click(toggle)
    expect(within(reference).getByRole('link', { name: 'wiki' })).toBeVisible()
  })
})

<<<<<<< HEAD
describe('docsContent', () => {
  it('drops the front matter and the authors comments from a page', () => {
    expect(pageText('---\ntitle: A page\n---\n\n<!-- TODO: intro -->\n\nSome text.\n')).toBe('Some text.')
    // a checkout with core.autocrlf has Windows line endings in the .md files
    expect(pageText('---\r\ntitle: A page\r\n---\r\n\r\n<!-- TODO: intro -->\r\n\r\nSome text.\r\n')).toBe('Some text.')
=======
describe('VideoCard', () => {
  it('plays a video file of the page with controls, under its title and description', () => {
    const { container } = render(<VideoCard video={{ title: 'Getting around', description: 'The windows.', src: '/videos/getting-around.mp4' }} />)
    expect(screen.getByRole('heading', { name: 'Getting around' })).toBeInTheDocument()
    expect(screen.getByText('The windows.')).toBeInTheDocument()
    const video = container.querySelector('video')!
    expect(video).toHaveAttribute('src', '/videos/getting-around.mp4')
    expect(video).toHaveAttribute('controls')
>>>>>>> main
  })

  it('embeds a YouTube video in a titled frame', () => {
    render(<VideoCard video={{ title: 'On YouTube', src: 'https://www.youtube.com/watch?v=abc123XYZ_-' }} />)
    expect(screen.getByTitle('On YouTube')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/abc123XYZ_-')
  })
})

describe('videoSource', () => {
  it.each([
    ['https://www.youtube.com/watch?v=abc123XYZ_-', 'https://www.youtube-nocookie.com/embed/abc123XYZ_-'],
    ['https://youtube.com/watch?feature=share&v=abc123XYZ_-', 'https://www.youtube-nocookie.com/embed/abc123XYZ_-'],
    ['https://youtu.be/abc123XYZ_-', 'https://www.youtube-nocookie.com/embed/abc123XYZ_-'],
    ['https://www.youtube.com/embed/abc123XYZ_-', 'https://www.youtube-nocookie.com/embed/abc123XYZ_-'],
    ['https://www.loom.com/share/0123456789abcdef', 'https://www.loom.com/embed/0123456789abcdef'],
  ])('embeds %s', (src, url) => expect(videoSource(src)).toEqual({ kind: 'embed', url }))

  it('plays any other source as a video file', () => {
    expect(videoSource('/videos/a.mp4')).toEqual({ kind: 'file', url: '/videos/a.mp4' })
    expect(videoSource('https://example.com/a.mp4')).toEqual({ kind: 'file', url: 'https://example.com/a.mp4' })
  })
})
