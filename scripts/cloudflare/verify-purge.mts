/**
 * Checks, on this machine, that a change to public content reaches everyone at the same moment: both copies of the app refresh, and
 * Cloudflare's copies are cleared, without ever clearing them for a student's own submission and without going over the Free plan's
 * purge limit.
 *
 *   (build once)   git worktree add /tmp/qsbuild HEAD && cd /tmp/qsbuild && npm ci && npm run build
 *   npx tsx scripts/cloudflare/verify-purge.mts --app-dir=/tmp/qsbuild [--caddy=/path/to/caddy]
 *
 * It starts TWO production copies of the app (as the server runs them), the real Caddy file in front, the edge simulator in front of
 * that, and a pretend Cloudflare API that clears the simulator's cache when it is asked to purge. Changes are made the way a script
 * does it, through POST /api/revalidate (the same refresh() that staff edits and teachers' saves call); nothing is written to the
 * database. Nothing leaves this machine.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, request as httpRequest } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HOST } from '../../src/lib/edge/cache-rules.ts'
import { REAL_CADDYFILE, localCaddyfile } from './caddy-local.mts'
import { startEdge } from './edge-sim.mts'

const arg = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
const APP_DIR = arg('app-dir', '/tmp/qsbuild')
const CADDY_BIN = arg('caddy', process.env.CADDY_BIN ?? 'caddy')
const A = 3997
const B = 3998
const CADDY = 18088
const EDGE = 14010
const FAKE = 18998

let passed = 0
let failed = 0
const check = (ok: boolean, name: string, detail = '') => {
  if (ok) passed++
  else failed++
  console.log(`  ${ok ? '✔' : '✖'} ${name}${!ok && detail ? `\n      ${detail}` : ''}`)
}
const group = (title: string) => console.log(`\n${title}`)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(condition: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (condition()) return true
    await wait(25)
  }
  return condition()
}

interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: Buffer
}
function get(port: number, path: string, method = 'GET', headers: Record<string, string> = {}, body?: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method, agent: false, headers: { 'user-agent': 'edge-verify', connection: 'close', ...headers } }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    req.end(body)
  })
}
const header = (r: Reply, name: string) => String(r.headers[name] ?? '')
const revalidate = (port: number, tags: string[]) =>
  get(port, '/api/revalidate', 'POST', { 'content-type': 'application/json', authorization: 'Bearer test-secret' }, JSON.stringify({ tags }))

const children: ChildProcess[] = []
const stopAll = () => children.forEach((c) => c.kill('SIGTERM'))
process.on('exit', stopAll)

if (!existsSync(join(APP_DIR, '.next', 'BUILD_ID'))) {
  console.error(`No production build in ${APP_DIR}. Build one first (see the top of this file).`)
  process.exit(2)
}

// ---- the pretend Cloudflare API ---------------------------------------------------------------------------------------------
type Mode = 'ok' | 'fail-twice' | 'prefix-refused' | 'all-fail'
const fake = { mode: 'ok' as Mode, failures: 0, purges: [] as Array<{ at: number; body: Record<string, unknown>; auth: string | undefined }>, calls: 0 }
const holder: { edge?: Awaited<ReturnType<typeof startEdge>> } = {}
const api = createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, unknown>
    const reply = (status: number, json: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(json))
    }
    if (req.url !== '/zones/zoneP/purge_cache' || req.method !== 'POST') return reply(404, { success: false })
    if (req.headers.authorization !== 'Bearer test-token') return reply(403, { success: false })
    fake.calls++
    if (fake.mode === 'all-fail') return reply(500, { success: false })
    if (fake.mode === 'fail-twice' && fake.failures < 2) {
      fake.failures++
      return reply(500, { success: false })
    }
    if (fake.mode === 'prefix-refused' && body.prefixes) return reply(400, { success: false, errors: [{ message: 'prefixes not allowed' }] })
    fake.purges.push({ at: Date.now(), body, auth: req.headers.authorization })
    holder.edge?.purge() // what a purge does: every copy under the host is gone
    reply(200, { success: true, result: { id: 'p' } })
  })
})
await new Promise<void>((resolve) => api.listen(FAKE, '127.0.0.1', resolve))

// ---- two copies of the app, Caddy, the edge ---------------------------------------------------------------------------------
const env = {
  ...process.env,
  REVALIDATE_SECRET: 'test-secret',
  APP_PEER_URLS: `http://127.0.0.1:${A},http://127.0.0.1:${B}`,
  CLOUDFLARE_PURGE_TOKEN: 'test-token',
  CLOUDFLARE_ZONE_ID: 'zoneP',
  CLOUDFLARE_API_BASE: `http://127.0.0.1:${FAKE}`,
  EDGE_PURGE_MIN_GAP_MS: '1500',
  EDGE_PURGE_RETRY_MS: '700,1500',
}
for (const port of [A, B]) children.push(spawn('npx', ['next', 'start', '-p', String(port)], { cwd: APP_DIR, env, stdio: 'ignore' }))
for (const port of [A, B]) {
  const up = await until(() => false, 0).then(async () => {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await get(port, '/')).status === 200) return true
      } catch {
        /* starting */
      }
      await wait(500)
    }
    return false
  })
  if (!up) {
    console.error(`the app copy on :${port} did not start`)
    process.exit(2)
  }
}
const work = mkdtempSync(join(tmpdir(), 'edge-purge-'))
const pool = join(work, 'pool')
mkdirSync(pool, { recursive: true })
writeFileSync(join(work, 'Caddyfile'), localCaddyfile(readFileSync(REAL_CADDYFILE, 'utf8'), { port: CADDY, upstream: [A, B], pool }))
children.push(spawn(CADDY_BIN, ['run', '--config', join(work, 'Caddyfile'), '--adapter', 'caddyfile'], { stdio: 'ignore' }))
for (let i = 0; i < 40; i++) {
  try {
    if ((await get(CADDY, '/')).status === 200) break
  } catch {
    /* starting */
  }
  await wait(250)
}
const edge = await startEdge({ origin: { host: '127.0.0.1', port: CADDY }, port: EDGE, stage: 2 })
holder.edge = edge
const viaEdge = (path: string) => get(EDGE, path)
const versionFile = join(APP_DIR, '.next', 'cache', 'qs-content-version')
const version = () => (existsSync(versionFile) ? readFileSync(versionFile, 'utf8') : '')

console.log(`two app copies on :${A} and :${B}, Caddy on :${CADDY}, the edge on :${EDGE}, a pretend Cloudflare on :${FAKE}`)

// ---------------------------------------------------------------------------------------------------------------------------
group('warm: pages are kept at the edge')
const PAGES = ['/', '/exam/end-term', '/pyq/java', '/program/data-science/foundation']
for (const path of PAGES) {
  const first = await viaEdge(path)
  const second = await viaEdge(path)
  check(first.status === 200 && header(second, 'cf-cache-status') === 'HIT', `${path.padEnd(36)} ${header(first, 'cf-cache-status')} then ${header(second, 'cf-cache-status')}`)
}
for (const port of [A, B]) {
  await get(port, '/exam/end-term')
  const r = await get(port, '/exam/end-term')
  check(header(r, 'x-nextjs-cache') === 'HIT', `the app copy on :${port} holds its own rendered page (x-nextjs-cache ${header(r, 'x-nextjs-cache')})`)
}
const versionBefore = version()

group('a teacher saves a solution or a video: both app copies refresh and Cloudflare is cleared, at once')
fake.purges.length = 0
const t0 = Date.now()
const done = await revalidate(A, ['catalogue', 'solutions'])
check(done.status === 200, `the change is accepted by copy A (${done.status})`, done.body.toString())
const arrived = await until(() => fake.purges.length >= 1, 3000)
const latency = fake.purges[0] ? fake.purges[0].at - t0 : -1
check(arrived && latency < 1500, `Cloudflare was asked to clear its copies ${latency} ms after the change`)
check(JSON.stringify(fake.purges[0]?.body) === JSON.stringify({ prefixes: [`${HOST}/`] }) && fake.purges[0]?.auth === 'Bearer test-token', 'it asked for everything under this host, with the purge token')
check(edge.cache.size === 0, `Cloudflare's copies are gone (${edge.cache.size} left)`)
check(version() !== versionBefore && version() !== '', 'the shared "content changed" signal was written, which the other copy reads')
for (const [name, port] of [['A (the one told)', A], ['B (not told)', B]] as const) {
  const r = await get(port, '/exam/end-term')
  check(header(r, 'x-nextjs-cache') !== 'HIT', `copy ${name}: its next answer is a rebuilt page, not the old one (x-nextjs-cache ${header(r, 'x-nextjs-cache')})`)
}
const fresh1 = await viaEdge('/exam/end-term')
const fresh2 = await viaEdge('/exam/end-term')
check(header(fresh1, 'cf-cache-status') === 'MISS' && header(fresh2, 'cf-cache-status') === 'HIT', `the next visitor gets the rebuilt page and then it is kept again (${header(fresh1, 'cf-cache-status')}, ${header(fresh2, 'cf-cache-status')})`)

group('a teacher saves a solution: not even the first visitor after it gets the old paper page')
{
  await wait(1700)
  const PAPER = '/pyq/java/end-term/13-sep-2026-1'
  for (const port of [A, B]) {
    await get(port, PAPER)
    await get(port, PAPER)
  }
  const warm = await get(A, PAPER)
  check(header(warm, 'x-nextjs-cache') === 'HIT', `the paper page is held by the app copies (${header(warm, 'x-nextjs-cache')})`)
  await revalidate(A, ['solutions'])
  await wait(300)
  for (const [name, port] of [['A', A], ['B', B]] as const) {
    const first = await get(port, PAPER)
    check(!['HIT', 'STALE'].includes(header(first, 'x-nextjs-cache')) && header(first, 'cache-control').includes('s-maxage'), `copy ${name}: the first visitor after the change gets a rebuilt page (x-nextjs-cache ${header(first, 'x-nextjs-cache')}), not the old one`, `cache-control "${header(first, 'cache-control')}"`)
  }
  const edgeFirst = await viaEdge(PAPER)
  check(['MISS', 'HIT'].includes(header(edgeFirst, 'cf-cache-status')) && edgeFirst.status === 200, `and at the edge it is a normal cacheable answer (${header(edgeFirst, 'cf-cache-status')})`)
}

group('the copies tell each other, and a relay never purges or relays on')
{
  await wait(1700)
  fake.purges.length = 0
  const unauthorised = await get(B, '/api/revalidate', 'POST', { 'content-type': 'application/json', authorization: 'Bearer wrong' }, JSON.stringify({ tags: ['catalogue'], peer: true }))
  check(unauthorised.status === 401, `a relay without the secret is refused (${unauthorised.status})`)
  await get(B, '/exam/end-term')
  const relayed = await get(B, '/api/revalidate', 'POST', { 'content-type': 'application/json', authorization: 'Bearer test-secret' }, JSON.stringify({ tags: ['catalogue'], peer: true }))
  await wait(1200)
  check(relayed.status === 200 && fake.purges.length === 0, `a relayed change expires that copy and does nothing more: no purge (${fake.purges.length}), no echo`)
  const after = await get(B, '/exam/end-term')
  check(header(after, 'x-nextjs-cache') !== 'HIT', `...and that copy's next answer is rebuilt (x-nextjs-cache ${header(after, 'x-nextjs-cache')})`)
}

group('a student submitting a paper changes nothing for anyone else')
await wait(1700)
fake.purges.length = 0
const versionNow = version()
const own = await revalidate(A, ['user:7ecde261-e36e-4184-947f-46dd163f814d'])
await revalidate(B, ['activity', 'search'])
await wait(1200)
check(own.status === 200 && fake.purges.length === 0, `no purge for a student's own attempt (${fake.purges.length})`)
check(version() === versionNow, 'and the shared signal is untouched, so nothing is reloaded for anyone')
check(edge.cache.size > 0, 'the pages Cloudflare holds are still there')

group('every kind of public change purges')
for (const tags of [['solutions'], ['spotlight'], ['taxonomy'], ['set:7ecde261-e36e-4184-947f-46dd163f814d'], ['catalogue']]) {
  await wait(1700)
  await viaEdge('/year/2026')
  fake.purges.length = 0
  await revalidate(tags[0] === 'solutions' ? B : A, tags)
  const ok = await until(() => fake.purges.length >= 1, 2500)
  check(ok && edge.cache.size === 0, `${tags[0].slice(0, 12).padEnd(12)} -> cleared`)
}

group('a burst of edits (an import, ten solutions saved together) stays inside the limit and loses nothing')
await wait(1700)
fake.purges.length = 0
const startBurst = Date.now()
let lastChange = 0
for (let i = 0; i < 20; i++) {
  await revalidate(i % 2 ? A : B, ['solutions'])
  lastChange = Date.now()
  await wait(30)
}
await wait(2500)
const inBurst = fake.purges.filter((p) => p.at >= startBurst)
check(inBurst.length >= 2 && inBurst.length <= 4, `20 changes in ${lastChange - startBurst} ms made ${inBurst.length} purge(s) (at most one first and one gathered, per app copy)`)
check(inBurst.length > 0 && inBurst[inBurst.length - 1].at >= lastChange - 50, 'the last purge came after the last change: nothing is left uncleared')
check(inBurst.length > 0 && inBurst[0].at - startBurst < 1000, `the first went at once (${inBurst[0] ? inBurst[0].at - startBurst : -1} ms)`)

group('Cloudflare failing or refusing')
await wait(1700)
fake.mode = 'fail-twice'
fake.failures = 0
fake.purges.length = 0
const callsBefore = fake.calls
await revalidate(A, ['spotlight'])
const retried = await until(() => fake.purges.length >= 1, 8000)
check(retried && fake.calls - callsBefore >= 3, `a failed purge is tried again until it works (${fake.calls - callsBefore} calls, then cleared)`)
await wait(1700)
fake.mode = 'prefix-refused'
fake.purges.length = 0
await revalidate(B, ['taxonomy'])
check(await until(() => fake.purges.length >= 1, 3000) && fake.purges[0].body.purge_everything === true, 'if Cloudflare will not take a prefix, the whole zone is cleared instead')
fake.mode = 'ok'
await wait(1700)
const saveWhileDown = Date.now()
fake.mode = 'all-fail'
const accepted = await revalidate(A, ['solutions'])
check(accepted.status === 200 && Date.now() - saveWhileDown < 1500, `saving is never held up or failed by Cloudflare being down (answered in ${Date.now() - saveWhileDown} ms, ${accepted.status})`)
fake.mode = 'ok'

group('a deploy: the server clears Cloudflare itself (deploy/vps/purge-edge.sh)')
await wait(1700)
const envFile = join(work, 'shared.env')
// Asynchronous on purpose: the pretend Cloudflare lives in this process and must be free to answer while the script waits for it.
const run = (file: string) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn('bash', ['deploy/vps/purge-edge.sh'], { env: { ...process.env, ENV_FILE: file, CF_API_BASE: `http://127.0.0.1:${FAKE}` } })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('exit', (status) => resolve({ status, stdout, stderr }))
  })
await viaEdge('/year/2025')
writeFileSync(envFile, 'OTHER=1\nCLOUDFLARE_PURGE_TOKEN="test-token"\nCLOUDFLARE_ZONE_ID=zoneP\n')
fake.purges.length = 0
let result = await run(envFile)
check(result.status === 0 && fake.purges.length === 1 && edge.cache.size === 0, `with the token on the server: ${result.stdout.trim()}`, result.stderr)
check(!`${result.stdout}${result.stderr}`.includes('test-token'), 'the token is never printed')
writeFileSync(envFile, 'OTHER=1\n')
result = await run(envFile)
check(result.status === 3, `with no token on the server it says so and exits 3 (so deploy.sh tries this machine's token): ${result.stderr.trim()}`)
writeFileSync(envFile, 'CLOUDFLARE_PURGE_TOKEN=test-token\nCLOUDFLARE_ZONE_ID=zoneP\n')
fake.mode = 'prefix-refused'
fake.purges.length = 0
result = await run(envFile)
check(result.status === 0 && fake.purges[0]?.body.purge_everything === true, 'a refused prefix falls back to the whole zone')
fake.mode = 'all-fail'
result = await run(envFile)
check(result.status === 1, 'a refused purge is an error, never silent success')
fake.mode = 'ok'

stopAll()
await edge.close()
api.close()
rmSync(work, { recursive: true, force: true })
console.log(`\n${failed === 0 ? 'ALL PASSED' : 'FAILED'}: ${passed} checks passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
