/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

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
  server: { // holds settings for the development server
    proxy: { // lists the request paths Vite should forward instead of handling itself
      '/api': { // any request starting with /api, sent on unchanged: the backend serves its API under /api
        target: 'http://127.0.0.1:8000',
      },
    },
  },
  test: { // settings for Vitest, the unit test runner (npm test)
    include: ['tests/**/*.test.{ts,tsx}'], // tests live in tests/, mirroring src/
    environment: 'jsdom', // tests run in a simulated browser page, so components can render
    setupFiles: './tests/support/setup.ts', // runs before every test file
  },
})
