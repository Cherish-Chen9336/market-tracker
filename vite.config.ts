/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { renameSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// The single-file plugin writes dist/index.html; give it the project's name.
const renameOutput = (): Plugin => ({
  name: 'rename-output',
  apply: 'build',
  enforce: 'post',
  closeBundle() {
    renameSync('dist/index.html', 'dist/market-tracker.html')
  },
})

// One self-contained HTML file: dist/market-tracker.html (opens offline).
export default defineConfig({
  plugins: [react(), viteSingleFile(), renameOutput()],
  build: {
    modulePreload: false,
    rollupOptions: { input: 'index.html', output: { entryFileNames: 'market-tracker.js' } },
  },
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'], testTimeout: 30_000 },
})
