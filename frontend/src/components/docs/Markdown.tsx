import type { ReactNode } from 'react'

// Shows markdown text as formatted text: headings, paragraphs, lists, tables, code blocks, quotes, and bold,
// italic, code and links within a line. It builds React elements (never HTML strings), so a page cannot add
// anything to the screen except what is here. It covers what Acquirium's documentation uses, not all of markdown.

// ---------- inside a line ----------

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[[^\]]+\]\([^)]+\))/

// Only web links open; a link to another page of the documentation is shown as text, since pages cannot be
// opened from a link yet
const isWebLink = (url: string) => /^https?:\/\//.test(url)

export function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 1) return <code key={index}>{part.slice(1, -1)}</code>
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={index}>{inline(part.slice(2, -2))}</strong>
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={index}>{inline(part.slice(1, -1))}</em>
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)
    if (link) {
      return isWebLink(link[2]) ? (
        <a key={index} href={link[2]} target="_blank" rel="noreferrer">
          {inline(link[1])}
        </a>
      ) : (
        <span key={index}>{inline(link[1])}</span>
      )
    }
    return part
  })
}

// ---------- blocks ----------

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'rule' }
  | { kind: 'quote'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'list'; items: ListItem[]; ordered: boolean }
type ListItem = { text: string; children: Block | null }

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/
const LIST_LINE = /^(\s*)([-*+]|\d+\.)\s+(.*)$/
const FENCE = /^\s*```\s*([\w+-]*)\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())

const startsBlock = (line: string, next: string | undefined) =>
  HEADING.test(line) || FENCE.test(line) || LIST_LINE.test(line) || /^\s*>/.test(line) || /^-{3,}\s*$/.test(line) || (line.includes('|') && next !== undefined && TABLE_RULE.test(next))

// The lines of a list (and what is indented under its items) as items, each with the list nested under it
function listBlock(lines: string[]): Block {
  const first = LIST_LINE.exec(lines[0])!
  const indent = first[1].length
  const items: ListItem[] = []
  let at = 0
  while (at < lines.length) {
    const match = LIST_LINE.exec(lines[at])
    if (!match || match[1].length !== indent) break
    let text = match[3]
    const nested: string[] = []
    at += 1
    while (at < lines.length) {
      const line = lines[at]
      const deeper = LIST_LINE.exec(line)
      if (deeper && deeper[1].length > indent) nested.push(line)
      else if (!deeper && /^\s+\S/.test(line) && nested.length === 0) text += ` ${line.trim()}` // a wrapped line of the item
      else if (!deeper && /^\s+\S/.test(line)) nested.push(line)
      else break
      at += 1
    }
    items.push({ text, children: nested.length && LIST_LINE.test(nested[0]) ? listBlock(nested) : null })
  }
  return { kind: 'list', items, ordered: /^\d/.test(first[2]) }
}

export function parse(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const blocks: Block[] = []
  let at = 0
  while (at < lines.length) {
    const line = lines[at]
    if (line.trim() === '') {
      at += 1
      continue
    }
    const fence = FENCE.exec(line)
    if (fence) {
      const code: string[] = []
      at += 1
      while (at < lines.length && !FENCE.test(lines[at])) code.push(lines[at++])
      at += 1 // the closing fence
      blocks.push({ kind: 'code', language: fence[1], text: code.join('\n') })
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] })
      at += 1
      continue
    }
    if (/^-{3,}\s*$/.test(line)) {
      blocks.push({ kind: 'rule' })
      at += 1
      continue
    }
    if (line.includes('|') && at + 1 < lines.length && TABLE_RULE.test(lines[at + 1])) {
      const rows: string[][] = []
      let end = at + 2
      while (end < lines.length && lines[end].includes('|') && lines[end].trim() !== '') rows.push(cells(lines[end++]))
      blocks.push({ kind: 'table', header: cells(line), rows })
      at = end
      continue
    }
    if (/^\s*>/.test(line)) {
      const quoted: string[] = []
      while (at < lines.length && /^\s*>/.test(lines[at])) quoted.push(lines[at++].replace(/^\s*>\s?/, ''))
      blocks.push({ kind: 'quote', text: quoted.join(' ') })
      continue
    }
    if (LIST_LINE.test(line)) {
      const listLines: string[] = []
      while (at < lines.length && lines[at].trim() !== '' && (LIST_LINE.test(lines[at]) || /^\s+\S/.test(lines[at]))) listLines.push(lines[at++])
      blocks.push(listBlock(listLines))
      continue
    }
    const paragraph: string[] = []
    while (at < lines.length && lines[at].trim() !== '' && (paragraph.length === 0 || !startsBlock(lines[at], lines[at + 1]))) paragraph.push(lines[at++].trim())
    blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
  }
  return blocks
}

function BlockView({ block }: { block: Block }): ReactNode {
  switch (block.kind) {
    case 'heading': {
      const Tag = `h${Math.min(block.level + 3, 6)}` as 'h4' | 'h5' | 'h6' // under the page's section titles
      return <Tag className={`md-heading md-heading-${block.level}`}>{inline(block.text)}</Tag>
    }
    case 'code':
      return (
        <pre className="md-code" data-language={block.language || undefined}>
          <code>{block.text}</code>
        </pre>
      )
    case 'paragraph':
      return <p>{inline(block.text)}</p>
    case 'rule':
      return <hr />
    case 'quote':
      return <blockquote>{inline(block.text)}</blockquote>
    case 'table':
      return (
        <div className="md-table">
          <table>
            <thead>
              <tr>
                {block.header.map((cell, index) => (
                  <th key={index}>{inline(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, i) => (
                    <td key={i}>{inline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul'
      return (
        <List>
          {block.items.map((item, index) => (
            <li key={index}>
              {inline(item.text)}
              {item.children && <BlockView block={item.children} />}
            </li>
          ))}
        </List>
      )
    }
  }
}

function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      {parse(text).map((block, index) => (
        <BlockView key={index} block={block} />
      ))}
    </div>
  )
}

export default Markdown
