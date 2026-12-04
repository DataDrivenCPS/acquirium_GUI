// The text of the documentation pages that are bundled with the GUI, kept in content/ under the same paths as in
// docsIndex.ts. Vite reads each file as text at build time, so nothing is fetched at run time. Only the tutorials,
// which teach the use of this website, are bundled so far.
const files = import.meta.glob('./content/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

// A page's text as it is shown: without the front matter (the title block at the top) and without comments
// meant for the authors, such as '<!-- TODO: intro -->'
export function pageText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n') // Fixes: a checkout with git's core.autocrlf has Windows line endings, and the front matter was shown
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/<!--[\s\S]*?-->\n?/g, '')
    .trim()
}

// The text of the page at this path ('tutorials/first-query.md'), or null when it is not bundled
export function docContent(path: string): string | null {
  const raw = files[`./content/${path}`]
  return raw === undefined ? null : pageText(raw)
}
