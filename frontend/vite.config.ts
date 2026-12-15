/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The port the backend listens on under npm run dev, unless a --port flag names another
const DEFAULT_API_PORT = 8000

// The backend's port under npm run dev. The dev script (package.json) gives Vite the backend's flags too, after a
// `--` that makes Vite ignore them, so `npm run dev -- --port 8001` moves the backend and this proxy together.
// The last --port wins, as in the backend's own flag parser. Flags before the `--` are Vite's (its --port is the page's).
export function apiPort(argv: string[]): number {
  const separator = argv.indexOf('--')
  if (separator < 0) return DEFAULT_API_PORT
  const flags = argv.slice(separator + 1)
  let port = DEFAULT_API_PORT
  flags.forEach((flag, index) => {
    const value = flag === '--port' ? flags[index + 1] : flag.startsWith('--port=') ? flag.slice('--port='.length) : undefined
    if (value !== undefined && /^\d+$/.test(value)) port = Number(value)
  })
  return port
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  base: '/', // the backend serves the built page from the site root
  build: { // settings for npm run build
    outDir: '../backend/acquirium_gui/web', // into the backend package: the backend serves it and the wheel carries it
    emptyOutDir: true, // the folder is outside the frontend, so Vite must be told it may clear it
    // The oldest browsers the build supports. These match Vite 8's default ('baseline-widely-available');
    // naming them keeps a Vite upgrade from changing the list unnoticed.
    target: ['chrome111', 'edge111', 'firefox114', 'safari16.4', 'ios16.4'],
  },
  server: { // the development server (npm run dev)
    proxy: { // request paths Vite forwards instead of serving itself
      '/api': { // any request starting with /api, sent on unchanged: the backend serves its API under /api
        target: `http://127.0.0.1:${apiPort(process.argv)}`, // process.argv: the command line Vite was started with
      },
    },
  },
  test: { // settings for Vitest, the unit test runner (npm test)
    include: ['tests/**/*.test.{ts,tsx}'], // tests live in tests/, mirroring src/
    environment: 'jsdom', // tests run in a simulated browser page, so components can render
    setupFiles: './tests/support/setup.ts', // runs before every test file
  },
})
