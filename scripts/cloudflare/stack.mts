/**
 * Starts the whole chain on this machine so a browser can be pointed at it:
 *
 *   browser -> edge simulator (:14000) -> the production Caddy file (:18080) -> `next start` (:3999)
 *
 *   npx next build && npx next start -p 3999        (in another terminal)
 *   npx tsx scripts/cloudflare/stack.mts --stage=2 [--caddy=/path/to/caddy]
 *   open http://127.0.0.1:14000/
 *
 * Every response carries `cf-cache-status` (HIT, MISS, DYNAMIC...) and `x-sim-rules`, as a quick view of what would be kept.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Stage } from '../../src/lib/edge/cache-rules.ts'
import { REAL_CADDYFILE, localCaddyfile } from './caddy-local.mts'
import { startEdge } from './edge-sim.mts'

const arg = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
const stage = Number(arg('stage', '1')) as Stage
const origin = Number(arg('origin', '3999'))
const caddyBin = arg('caddy', process.env.CADDY_BIN ?? 'caddy')

const work = mkdtempSync(join(tmpdir(), 'edge-stack-'))
const pool = join(work, 'pool')
mkdirSync(join(pool, '_next', 'static'), { recursive: true })
const file = join(work, 'Caddyfile')
writeFileSync(file, localCaddyfile(readFileSync(REAL_CADDYFILE, 'utf8'), { port: 18080, upstream: origin, pool }))
const caddy = spawn(caddyBin, ['run', '--config', file, '--adapter', 'caddyfile'], { stdio: 'inherit' })
process.on('exit', () => caddy.kill('SIGTERM'))
process.on('SIGINT', () => process.exit(0))
process.on('SIGTERM', () => process.exit(0))
await new Promise((r) => setTimeout(r, 1500))
const edge = await startEdge({ origin: { host: '127.0.0.1', port: 18080 }, port: 14000, stage })
console.log(`stage ${stage}: http://127.0.0.1:14000/  (Caddy :18080, site :${origin}); Ctrl-C to stop`)
setInterval(() => console.log(`requests ${edge.stats.requests}, to the site ${edge.stats.originRequests}`, edge.stats.byStatus), 20000).unref()
