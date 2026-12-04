import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import config from '../vite.config'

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

describe('npm scripts', () => {
  const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts as Record<string, string>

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
