import { PoliteClient } from './lib/http.ts'
import { DEFAULT_DATA_DIR, runRefresh } from './refresh.ts'

// `npm run data` : download, check and save the data snapshot (about 20 minutes).
const force = process.argv.includes('--force')
const stamp = () => new Date().toISOString().slice(11, 19)
const log = (line: string) => console.log(`[${stamp()}] ${line}`)

const client = new PoliteClient({ log })
const result = await runRefresh({ client, dataDir: DEFAULT_DATA_DIR, force, log })
console.log('\n' + result.text)
process.exitCode = result.outcome === 'saved' || result.outcome === 'skipped' ? 0 : 1
