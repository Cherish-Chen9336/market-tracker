import { execFileSync, spawn } from 'node:child_process'
import path from 'node:path'
import { runAuto } from './auto-run.ts'
import { PoliteClient } from './lib/http.ts'
import { DEFAULT_DATA_DIR } from './refresh.ts'

// `npm run auto -- --shown-day=YYYY-MM-DD` : the only command an unattended run starts.
const root = path.resolve(import.meta.dirname, '..')
const shownDay = process.argv.find((a) => a.startsWith('--shown-day='))?.slice('--shown-day='.length)
const stamp = () => new Date().toISOString().slice(11, 19)
const log = (line: string) => console.log(`[${stamp()}] ${line}`)

function commit(): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return 'unknown'
  }
}

const build = () =>
  new Promise<void>((resolve, reject) => {
    const child = spawn('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' })
    child.on('error', reject)
    child.on('close', (code, signal) => (code === 0 ? resolve() : reject(new Error(`npm run build ended with ${signal ?? `code ${code}`}`))))
  })

const client = new PoliteClient({ log })
const result = await runAuto({
  shownDay,
  client,
  clock: () => new Date(),
  dataDir: DEFAULT_DATA_DIR,
  distDir: path.join(root, 'dist'),
  build,
  commit: commit(),
  log,
})
console.log('\n' + result.text)
process.exitCode = result.exitCode
