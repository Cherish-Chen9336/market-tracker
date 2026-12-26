/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync, renameSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { embedJson } from './scripts/embed.ts'

// The single-file plugin writes dist/index.html; give it the project's name.
const renameOutput = (): Plugin => ({
  name: 'rename-output',
  apply: 'build',
  enforce: 'post',
  closeBundle() {
    renameSync('dist/index.html', 'dist/market-tracker.html')
  },
})

// The page carries its data: the real snapshot if data/snapshot.json exists, otherwise an invented
// sample that the page marks as "SAMPLE DATA". Real data is never committed (data/ is ignored).
const REAL = 'data/snapshot.json'
const SAMPLE = 'tests/fixtures/sample-heatmap.json'
const isSample = !existsSync(REAL)
const snapshotText = embedJson(JSON.parse(readFileSync(isSample ? SAMPLE : REAL, 'utf8')))

// One self-contained HTML file: dist/market-tracker.html (opens offline).
export default defineConfig({
  define: { __SNAPSHOT__: snapshotText, __IS_SAMPLE__: JSON.stringify(isSample) },
  plugins: [react(), viteSingleFile(), renameOutput()],
  build: {
    modulePreload: false,
    rollupOptions: { input: 'index.html', output: { entryFileNames: 'market-tracker.js' } },
  },
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'], setupFiles: ['tests/setup.ts'], testTimeout: 30_000 },
})
