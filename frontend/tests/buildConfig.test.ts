import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import config, { apiPort } from '../vite.config'

// The production build is served by the backend at /, for current Chrome, Edge, Firefox and Safari
describe('production build settings', () => {
  it('is served from the site root', () => {
    expect(config.base).toBe('/')
  })

  it('names the oldest browsers it supports instead of relying on the Vite default', () => {
    expect(config.build?.target).toEqual(['chrome111', 'edge111', 'firefox114', 'safari16.4', 'ios16.4'])
  })

  it('writes the build into the backend package, which the wheel carries and the backend serves', () => {
    expect(config.build?.outDir).toBe('../backend/acquirium_gui/web')
    expect(config.build?.emptyOutDir).toBe(true) // the folder is outside the frontend, so Vite must be told it may clear it
  })

  it('keeps source maps out of the build', () => {
    expect(config.build?.sourcemap ?? false).toBe(false)
  })
})

describe('dev proxy', () => {
  it('forwards /api to the backend without changing the path', () => {
    const proxy = config.server?.proxy?.['/api']
    expect(proxy).toMatchObject({ target: 'http://127.0.0.1:8000' })
    expect(proxy).not.toHaveProperty('rewrite')
  })
})

// npm run dev gives Vite the backend's flags after a `--`, so the proxy can follow the backend to another port
describe('dev API port', () => {
  const vite = ['node', 'node_modules/vite/bin/vite.js']

  it('is 8000 when no flag names another', () => {
    expect(apiPort(vite)).toBe(8000)
    expect(apiPort([...vite, '--'])).toBe(8000)
    expect(apiPort([...vite, '--', '--address', 'http://127.0.0.1:9000'])).toBe(8000) // a port inside an address is Acquirium's
  })

  it('follows the backend --port flag, written either way', () => {
    expect(apiPort([...vite, '--', '--address', 'http://127.0.0.1:8000', '--port', '8001'])).toBe(8001)
    expect(apiPort([...vite, '--', '--port=8002'])).toBe(8002)
  })

  it('takes the last --port, as the backend does', () => {
    expect(apiPort([...vite, '--', '--port', '8001', '--port', '8003'])).toBe(8003)
  })

  it("leaves Vite's own --port alone: before the -- it is the page's port", () => {
    expect(apiPort([...vite, '--port', '3000'])).toBe(8000)
    expect(apiPort([...vite, '--port', '3000', '--', '--port', '8001'])).toBe(8001)
  })

  it('keeps 8000 for a port that is not a number, which the backend refuses to start on anyway', () => {
    expect(apiPort([...vite, '--', '--port', 'abc'])).toBe(8000)
    expect(apiPort([...vite, '--', '--port'])).toBe(8000)
  })
})

describe('npm scripts', () => {
  const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts as Record<string, string>

  it('dev gives its flags to the backend and, after a -- that makes Vite ignore them, to Vite, so --port moves both', () => {
    expect(scripts.dev).toContain('python -m acquirium_gui --port 8000 {@}') // a later --port wins over this one
    expect(scripts.dev).toContain('vite.js -- {@}')
  })

  it('start builds the page, then runs the launcher so flags after -- reach it', () => {
    expect(scripts.start).toMatch(/^npm run build && uv run .*python -m acquirium_gui$/)
  })

  it('build:wheel builds the page and then only the wheel, so releases need no separate copy step', () => {
    expect(scripts['build:wheel']).toBe('npm run build && uv build --directory ../backend --wheel')
  })

  it('does not use the old uvicorn command anywhere', () => {
    for (const command of Object.values(scripts)) expect(command).not.toContain('uvicorn')
  })
})
