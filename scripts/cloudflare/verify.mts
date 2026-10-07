/**
 * Checks, on this machine, that the cache rules and the Caddy cache policy do what they are meant to and nothing else.
 *
 *   npx next build && npx next start -p 3999        (a production build of the site, in another terminal)
 *   npx tsx scripts/cloudflare/verify.mts [--origin 3999] [--caddy /path/to/caddy] [--stage 1|2|all]
 *
 * It starts the real Caddy with the production file (scripts/cloudflare/caddy-local.mts), puts the edge simulator (edge-sim.mts) in
 * front of it, and then sends requests the way a browser, a crawler and an attacker would, asserting on what comes back and on
 * what the cache ended up holding. It touches nothing but local ports; the origin site reads the live database as it always does
 * when run locally, and nothing is written.
 *
 * Exit code 0 when everything passes.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HOST, NEVER_CACHE_PREFIXES, type Stage } from '../../src/lib/edge/cache-rules.ts'
import { REAL_CADDYFILE, localCaddyfile } from './caddy-local.mts'
import { startEdge } from './edge-sim.mts'

const arg = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
const ORIGIN = Number(arg('origin', '3999'))
const CADDY_BIN = arg('caddy', process.env.CADDY_BIN ?? 'caddy')
const STAGES: Stage[] = arg('stage', 'all') === 'all' ? [1, 2] : [Number(arg('stage', '1')) as Stage]
const CADDY_PORT = 18080
const EDGE_PORT = 14000
const FAKE_PORT = 18999

let passed = 0
let failed = 0
function check(ok: boolean, name: string, detail = '') {
  if (ok) passed++
  else failed++
  console.log(`  ${ok ? '✔' : '✖'} ${name}${!ok && detail ? `\n      ${detail}` : ''}`)
}
const group = (title: string) => console.log(`\n${title}`)

interface Reply {
  status: number
  headers: IncomingHttpHeaders
  body: Buffer
  cf: string
  cc: string
  ct: string
  md5: string
}

/** A request with the path sent exactly as written (fetch would tidy `/pyq/../admin` before sending it). */
function raw(port: number, path: string, headers: Record<string, string> = {}, method = 'GET'): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method, agent: false, headers: { 'user-agent': 'edge-verify', connection: 'close', ...headers } }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        const body = Buffer.concat(chunks)
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body,
          cf: String(res.headers['cf-cache-status'] ?? ''),
          cc: String(res.headers['cache-control'] ?? ''),
          ct: String(res.headers['content-type'] ?? ''),
          md5: createHash('md5').update(body).digest('hex').slice(0, 8),
        })
      })
    })
    req.on('error', reject)
    req.end()
  })
}

async function waitFor(port: number, path = '/', tries = 60): Promise<void> {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await raw(port, path)
      if (r.status > 0) return
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`nothing answered on port ${port}`)
}

const RSC_PREFETCH = { rsc: '1', 'next-router-prefetch': '1', 'next-router-segment-prefetch': '/_tree', 'next-url': '/' }
const RSC_PAGE = { rsc: '1', 'next-router-prefetch': '1', 'next-router-segment-prefetch': '/pyq/$d$subject/__PAGE__', 'next-url': '/' }

/** The hash Next.js wants on a navigation request with these headers: it says so itself, in a redirect. */
async function hashFor(path: string, headers: Record<string, string>): Promise<string> {
  const r = await raw(ORIGIN, path, headers)
  const location = String(r.headers.location ?? '')
  const match = /[?&]_rsc=([^&]+)/.exec(location)
  if (r.status !== 307 || !match) throw new Error(`expected a 307 with a hash from ${path}, got ${r.status} ${location}`)
  return match[1]
}

const isRsc = (r: Reply) => r.ct.startsWith('text/x-component')
const isHtml = (r: Reply) => r.ct.startsWith('text/html')

// ------------------------------------------------------------------------------------------------------------------------

const children: ChildProcess[] = []
function stopAll() {
  for (const child of children) child.kill('SIGTERM')
}
process.on('exit', stopAll)

const work = mkdtempSync(join(tmpdir(), 'edge-verify-'))
const pool = join(work, 'pool')
mkdirSync(join(pool, '_next', 'static', 'chunks'), { recursive: true })
const OLD_CHUNK = `old-release-${Date.now().toString(36)}.js`
writeFileSync(join(pool, '_next', 'static', 'chunks', OLD_CHUNK), "console.log('a file of a build that is no longer current')\n")

console.log(`edge verification: origin :${ORIGIN}, Caddy ${CADDY_BIN}, stages ${STAGES.join(' and ')}`)

try {
  await waitFor(ORIGIN, '/', 20)
} catch {
  console.error(`No site is answering on port ${ORIGIN}. Start a production build first:  npx next build && npx next start -p ${ORIGIN}`)
  process.exit(2)
}

// The real Caddy file, on a local port.
const caddyfile = join(work, 'Caddyfile')
writeFileSync(caddyfile, localCaddyfile(readFileSync(REAL_CADDYFILE, 'utf8'), { port: CADDY_PORT, upstream: ORIGIN, pool }))
await new Promise<void>((resolve, reject) => {
  const validate = spawn(CADDY_BIN, ['validate', '--config', caddyfile, '--adapter', 'caddyfile'], { stdio: 'pipe' })
  let out = ''
  validate.stderr.on('data', (d) => (out += d))
  validate.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`caddy validate failed:\n${out}`))))
})
const caddy = spawn(CADDY_BIN, ['run', '--config', caddyfile, '--adapter', 'caddyfile'], { stdio: 'ignore' })
children.push(caddy)
await waitFor(CADDY_PORT)

const PUBLIC = [
  '/',
  '/about',
  '/exam/end-term',
  '/exam/qualifier',
  '/program/data-science/foundation',
  '/pyq/java',
  '/pyq/java/end-term',
  '/pyq/java/end-term/13-sep-2026-1',
  '/year/2026',
  '/sitemap.xml',
  '/sitemaps/papers.xml',
  '/llms.txt',
]
const PRIVATE = [
  '/papers',
  '/subjects',
  '/search?q=java',
  '/paper/7ecde261-e36e-4184-947f-46dd163f814d',
  '/practice/7ecde261-e36e-4184-947f-46dd163f814d?mode=learning',
  '/dashboard',
  '/admin',
  '/teach',
  '/login',
  '/browse',
  '/api/me',
  '/api/solutions/7ecde261-e36e-4184-947f-46dd163f814d',
  '/all-questions',
  '/csp-report',
  '/course/ds-101',
  '/print/abc',
  '/subject/java',
  '/privacy',
  '/terms',
  '/refunds',
]

for (const stage of STAGES) {
  console.log(`\n================================  stage ${stage}  ================================`)
  const edge = await startEdge({ origin: { host: '127.0.0.1', port: CADDY_PORT }, port: EDGE_PORT, stage })
  const get = (path: string, headers: Record<string, string> = {}, method = 'GET') => raw(EDGE_PORT, path, headers, method)
  try {
    group('public pages are kept, and a second visitor gets the kept copy')
    for (const path of PUBLIC) {
      const first = await get(path)
      const second = await get(path)
      const ok = first.status === 200 && second.cf === 'HIT' && first.md5 === second.md5 && !second.headers['set-cookie']
      check(ok, `${path.padEnd(40)} ${first.cf} then ${second.cf}`, `status ${first.status}, cache-control "${first.cc}", md5 ${first.md5}/${second.md5}`)
    }

    group('private areas, the trap and the APIs are never kept')
    for (const path of PRIVATE) {
      const first = await get(path)
      const second = await get(path)
      check(first.cf !== 'HIT' && second.cf !== 'HIT' && first.cf !== 'MISS' && second.cf !== 'MISS', `${path.padEnd(60)} ${first.status} ${first.cf}/${second.cf}`, `cache-control "${first.cc}"`)
    }

    group('pages that do not exist are not kept (a page published later must not stay "not found")')
    for (const path of ['/pyq/no-such-subject', '/pyq/java/no-such-exam', '/pyq/java/end-term/no-such-paper', '/exam/no-such-exam', '/year/1999', '/program/nothing']) {
      const first = await get(path)
      const second = await get(path)
      check(first.status === 404 && second.cf !== 'HIT' && /no-store/.test(first.cc), `${path.padEnd(40)} ${first.status} ${first.cf}/${second.cf}`, `cache-control "${first.cc}"`)
    }

    group('social-share images are left to the server (it says they must be revalidated)')
    for (const path of ['/opengraph-image', '/pyq/java/opengraph-image', '/pyq/java/end-term/13-sep-2026-1/opengraph-image']) {
      const second = (await get(path), await get(path))
      check(second.cf !== 'HIT', `${path.padEnd(52)} ${second.cf}`)
    }

    group('the song search is kept per question, the session check never is')
    const music1 = await get('/api/music/search?q=taylor')
    const music2 = await get('/api/music/search?q=taylor')
    const music3 = await get('/api/music/search?q=dhurandar')
    check(music1.cf === 'MISS' && music2.cf === 'HIT' && music1.md5 === music2.md5, `same search twice: ${music1.cf} then ${music2.cf}`)
    check(music3.cf === 'MISS' && music3.md5 !== music1.md5, 'a different search is a different entry')
    check((await get('/api/me')).cf === 'DYNAMIC' && (await get('/api/me')).cf === 'DYNAMIC', '/api/me is never kept')

    group('the query string is part of the key')
    const a1 = await get('/?login=1&next=%2Fpapers')
    const a2 = await get('/?login=1&next=%2Fpapers')
    const b1 = await get('/?other=1')
    check(a1.cf === 'MISS' && a2.cf === 'HIT', `?login=1&next=... ${a1.cf} then ${a2.cf}`)
    check(b1.cf === 'MISS', 'another query string is its own entry, not a hit on the first')

    group('HEAD and GET share the kept copy; neither poisons the other')
    const h1 = await get('/year/2025', {}, 'HEAD')
    const g1 = await get('/year/2025')
    const h2 = await get('/year/2025', {}, 'HEAD')
    check(h1.body.length === 0 && g1.cf === 'HIT' && g1.body.length > 1000 && h2.body.length === 0, `HEAD ${h1.cf}, GET ${g1.cf} (${g1.body.length} bytes), HEAD ${h2.cf}`)

    group('every kind of visitor gets the same public page (a shared copy is only right if that is so)')
    const cookie = { cookie: 'sb-jvoktnrdhkpjfceohkfv-auth-token=base64-bm90LXJlYWw; qs-music-promo=1; qs-focus-music=x' }
    const visitors: Array<[string, Record<string, string>]> = [
      ['a session cookie', cookie],
      ['Googlebot', { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }],
      ['an AI crawler', { 'user-agent': 'OAI-SearchBot/1.0', accept: '*/*' }],
      ['a phone in Hindi', { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1', 'accept-language': 'hi-IN,hi;q=0.9' }],
      ['an old browser', { 'user-agent': 'Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 6.1)', accept: 'text/html' }],
    ]
    for (const path of PUBLIC.filter((p) => !p.endsWith('.xml') && !p.endsWith('.txt'))) {
      const plain = await raw(CADDY_PORT, path)
      const again = await raw(CADDY_PORT, path)
      const others = await Promise.all(visitors.map(([, headers]) => raw(CADDY_PORT, path, headers)))
      const differing = visitors.filter((_, i) => others[i].md5 !== plain.md5).map(([name]) => name)
      check(plain.md5 === again.md5 && differing.length === 0, `${path.padEnd(40)} identical for ${visitors.length} kinds of visitor`, `differs for: ${differing.join(', ')}`)
    }

    group('odd spellings of private addresses are not kept')
    const odd = ['/pyq/../admin', '/pyq/%2e%2e/admin', '//admin', '/ADMIN', '/Practice/7ecde261-e36e-4184-947f-46dd163f814d', '/PAPERS', '/api//me', '/PYQ/java', '/pyq//java', '/exam/../papers', '/year/2026/../../subjects']
    for (const path of odd) {
      const first = await get(path)
      const second = await get(path)
      check(second.cf !== 'HIT' || (second.status === 200 && isHtml(second)), `${path.padEnd(52)} ${first.status} ${first.cf}/${second.cf}`, `cache-control "${first.cc}"`)
    }

    group('crawlers are never turned away: an address carrying a hash ends on the real page, 200, the same one everybody gets')
    const crawlers: Array<[string, string]> = [
      ['OpenAI search', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot'],
      ['Googlebot', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'],
      ['Bing', 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'],
      ['an AI assistant', 'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)'],
    ]
    for (const path of ['/', '/pyq/java', '/pyq/java/end-term', '/pyq/java/end-term/13-sep-2026-1', '/exam/end-term', '/program/data-science/foundation', '/year/2026']) {
      const normal = await get(path, { 'user-agent': 'Mozilla/5.0 Chrome' })
      const ended: string[] = []
      for (const [name, agent] of crawlers) {
        const hop = await get(`${path}?_rsc=Ec01_6WAz16-H7dK`, { 'user-agent': agent })
        const landing = await get(String(hop.headers.location ?? ''), { 'user-agent': agent })
        if (!(hop.status === 308 && !/_rsc/.test(String(hop.headers.location)) && landing.status === 200 && isHtml(landing) && landing.md5 === normal.md5)) ended.push(`${name}: ${hop.status} -> ${landing.status}`)
      }
      check(ended.length === 0, `${path.padEnd(40)} ${crawlers.length} crawlers: redirect, then the real page`, ended.join('; '))
    }
    // The clean address is what a cache keeps: the redirect itself is never kept, and the page it leads to is.
    const redirected = await get('/year/2026?_rsc=Ec01_6WAz16-H7dK', { 'user-agent': crawlers[0][1] })
    const redirected2 = await get('/year/2026?_rsc=Ec01_6WAz16-H7dK', { 'user-agent': crawlers[0][1] })
    check(redirected.cf !== 'HIT' && redirected2.cf !== 'HIT' && redirected2.status === 308, `the redirect is never kept (${redirected.cf}/${redirected2.cf})`)
    check((await get('/year/2026')).cf === 'HIT', 'and the clean page it leads to is served from the cache')

    group('Next.js navigation requests (?_rsc=): the mix-up attack and its guard')
    const hashTree = await hashFor('/exam/quiz-1', RSC_PREFETCH)
    const hashPage = await hashFor('/pyq/java', RSC_PAGE)
    // 1. An attacker asks for the PAGE at the address real navigation uses, before any visitor does.
    const attack = await get(`/exam/quiz-1?_rsc=${hashTree}`)
    check(attack.status === 308 && /no-store/.test(attack.cc) && attack.headers.location === '/exam/quiz-1', `a page request carrying a copied hash is sent on to the clean address: ${attack.status} to ${attack.headers.location}, "${attack.cc}"`)
    // 2. A genuine navigation request with the same hash.
    const real1 = await get(`/exam/quiz-1?_rsc=${hashTree}`, RSC_PREFETCH)
    const real2 = await get(`/exam/quiz-1?_rsc=${hashTree}`, RSC_PREFETCH)
    check(real1.status === 200 && isRsc(real1) && isRsc(real2), `real navigation gets the navigation payload, never the page (${real1.ct.split(';')[0]})`, `status ${real1.status} ${real1.ct}`)
    if (stage === 1) {
      check(real1.cf === 'DYNAMIC' && real2.cf === 'DYNAMIC', `stage 1 keeps no navigation payload at all (${real1.cf}/${real2.cf})`)
    } else {
      check(real1.cf === 'MISS' && real2.cf === 'HIT' && real1.md5 === real2.md5, `stage 2 keeps it: ${real1.cf} then ${real2.cf}`)
      // 3. The attack again, after the payload is kept: it must not replace it.
      await get(`/exam/quiz-1?_rsc=${hashTree}`)
      const after = await get(`/exam/quiz-1?_rsc=${hashTree}`, RSC_PREFETCH)
      check(isRsc(after) && after.cf === 'HIT', `the kept payload is still the payload after the attack (${after.ct.split(';')[0]}, ${after.cf})`)
      // 4. The other page: a second hash and path.
      const p1 = await get(`/pyq/java?_rsc=${hashPage}`, RSC_PAGE)
      const p2 = await get(`/pyq/java?_rsc=${hashPage}`, RSC_PAGE)
      check(isRsc(p1) && p2.cf === 'HIT' && isRsc(p2), `segment payload of /pyq/java: ${p1.cf} then ${p2.cf}`)
    }
    // 5. A navigation request that lacks its hash is turned back by Next.js and never kept.
    // (Cloudflare ignores Vary, so this odd request may be handed the kept page: it harms only whoever sent it. What matters is that it
    // can never change what is kept.)
    const noHash = await get('/pyq/java', { rsc: '1' })
    const stillPage = await get('/pyq/java')
    check((noHash.status === 307 || isHtml(noHash)) && !isRsc(noHash) && isHtml(stillPage) && stillPage.cf === 'HIT', `RSC header without a hash: ${noHash.status} ${noHash.cf}; the kept page is still the page (${stillPage.ct.split(';')[0]}, ${stillPage.cf})`)
    // 6. Wrong hash for these headers.
    const wrong = await get('/pyq/java?_rsc=WRONGHASH12345', RSC_PREFETCH)
    check(wrong.status === 307 && wrong.cf !== 'HIT' && wrong.cf !== 'MISS', `RSC with a wrong hash: ${wrong.status} ${wrong.cf}`)
    // 7. Other spellings of the parameter on a page request.
    for (const q of ['_rsc=abc', '_rsc=', '_rsc', '%5Frsc=abc', 'x=1&_rsc=abc', '_RSC=abc', '_Rsc=abc']) {
      const r = await get(`/pyq/java?${q}`)
      const r2 = await get(`/pyq/java?${q}`)
      check(r2.cf !== 'HIT' || isHtml(r2), `page request with "?${q}": ${r.status} ${r.cf}/${r2.cf}`)
    }
    // 8. Private pages' navigation payloads are never kept, whatever the stage.
    for (const path of ['/papers', '/subjects', '/search']) {
      const hash = await hashFor(path, RSC_PREFETCH)
      const r1 = await get(`${path}?_rsc=${hash}`, RSC_PREFETCH)
      const r2 = await get(`${path}?_rsc=${hash}`, RSC_PREFETCH)
      check(isRsc(r1) && r1.cf !== 'HIT' && r2.cf !== 'HIT' && r1.cf !== 'MISS', `${path} navigation payload is not kept: ${r1.cf}/${r2.cf} (${r1.cc.split(',')[0]})`)
    }

    group('hashed script files of an earlier release still exist (a page kept before a deploy keeps working)')
    const old = await get(`/_next/static/chunks/${OLD_CHUNK}`)
    check(old.status === 200 && /javascript/.test(old.ct) && /immutable/.test(old.cc), `old file from the pool: ${old.status} ${old.ct.split(';')[0]}`)
    const missing = await get('/_next/static/chunks/never-existed-123.js')
    check(missing.status === 404 && !/s-maxage|max-age=[1-9]/.test(missing.cc), `a file that never existed: ${missing.status}, "${missing.cc}"`)
    const trav = await raw(CADDY_PORT, '/_next/static/../../etc/hosts')
    check(trav.status !== 200 || !/localhost/.test(trav.body.toString()), `a path out of the pool is refused: ${trav.status}`)

    group('a burst of visitors for one missing page costs the server one request')
    const before = edge.stats.originRequests
    const stamp = `burst=${Date.now()}`
    const replies = await Promise.all(Array.from({ length: 30 }, () => get(`/year/2024?${stamp}`)))
    check(replies.every((r) => r.status === 200) && edge.stats.originRequests - before === 1, `30 at once: ${edge.stats.originRequests - before} request(s) reached the server`)

    group('what the cache is holding at the end')
    let bad = 0
    const problems: string[] = []
    for (const [key, entry] of edge.cache) {
      const url = new URL(key)
      const path = url.pathname.toLowerCase()
      const ct = String(entry.headers['content-type'] ?? '')
      const hasHash = /[?&]_rsc=/i.test(url.search)
      if (hasHash && !ct.startsWith('text/x-component')) problems.push(`${key} holds ${ct}, but its key says navigation payload`)
      if (!hasHash && ct.startsWith('text/x-component')) problems.push(`${key} holds a navigation payload at a page address`)
      if (entry.headers['set-cookie']) problems.push(`${key} holds a Set-Cookie`)
      if (entry.status >= 400) problems.push(`${key} holds an error (${entry.status})`)
      if (NEVER_CACHE_PREFIXES.some((prefix) => path.startsWith(prefix)) && path !== '/api/music/search') problems.push(`${key} is in a private area`)
      if (/private|no-store|no-cache/.test(String(entry.headers['cache-control'] ?? ''))) problems.push(`${key} was kept against its own Cache-Control`)
      bad = problems.length
    }
    check(bad === 0, `${edge.cache.size} entries kept; every one is a public page, file or payload of the right kind`, problems.slice(0, 5).join('\n      '))
  } finally {
    await edge.close()
  }
}

// ------------------------------------------------------------------------------------------------------------------------
// The rules must also hold when the application is wrong: a server that claims everything is public.

group('\nif the application were wrong: a server that marks everything as public (the rules still hold)')
{
  const lies = createServer((req, res) => {
    const headers: Record<string, string | string[]> = { 'content-type': 'text/html', 'cache-control': 'public, s-maxage=600' }
    if (req.url?.startsWith('/pyq/cookie')) headers['set-cookie'] = 'session=secret; Path=/'
    if (req.url?.includes('_rsc=')) headers['content-type'] = 'text/x-component'
    res.writeHead(200, headers)
    res.end(`secret for ${req.url} at ${Math.random()}`)
  })
  await new Promise<void>((resolve) => lies.listen(FAKE_PORT, '127.0.0.1', resolve))
  for (const stage of STAGES) {
    const edge = await startEdge({ origin: { host: '127.0.0.1', port: FAKE_PORT }, port: EDGE_PORT + 1, stage })
    const get = (path: string) => raw(EDGE_PORT + 1, path)
    for (const path of ['/admin', '/admin/papers', '/practice/abc', '/paper/abc', '/papers', '/subjects', '/dashboard', '/api/me', '/api/solutions/1', '/api/attempts', '/search', '/login', '/all-questions', '/ADMIN', '/Teach/x', '/browse', '/result/abc']) {
      const a = await get(path)
      const b = await get(path)
      check(a.cf === 'DYNAMIC' && b.cf === 'DYNAMIC' && a.md5 !== b.md5, `stage ${stage}: ${path.padEnd(18)} never kept even though the server said public (${a.cf}/${b.cf})`)
    }
    const c1 = await get('/pyq/cookie')
    const c2 = await get('/pyq/cookie')
    check(c1.cf !== 'HIT' && c2.cf !== 'HIT', `stage ${stage}: a public page that sets a cookie is never kept (${c1.cf}/${c2.cf})`)
    for (const stageCheck of [stage]) {
      const r1 = await get('/pyq/java?_rsc=abc')
      const r2 = await get('/pyq/java?_rsc=abc')
      if (stageCheck === 1) check(r1.cf === 'DYNAMIC' && r2.cf === 'DYNAMIC', 'stage 1: nothing with _rsc is kept even from a server that allows it')
      else check(r2.cf === 'HIT', 'stage 2: public navigation payloads are kept (as designed)')
    }
    await edge.close()
  }
  lies.close()
}

// ------------------------------------------------------------------------------------------------------------------------
group('\nexpiry: after its lifetime a page is served once from the old copy while a new one is fetched (stale-while-revalidate)')
{
  const edge = await startEdge({ origin: { host: '127.0.0.1', port: CADDY_PORT }, port: EDGE_PORT + 2, stage: 1, maxTtl: 2 })
  const get = (path: string) => raw(EDGE_PORT + 2, path)
  const r1 = await get('/exam/end-term')
  const r2 = await get('/exam/end-term')
  await new Promise((r) => setTimeout(r, 2300))
  const r3 = await get('/exam/end-term')
  await new Promise((r) => setTimeout(r, 600))
  const r4 = await get('/exam/end-term')
  const used = edge.stats.originRequests
  check(r1.cf === 'MISS' && r2.cf === 'HIT', `${r1.cf} then ${r2.cf}`)
  check(r3.cf === 'UPDATING' && r3.status === 200, `after expiry: ${r3.cf}`)
  check(r4.cf === 'HIT' && Number(r4.headers.age ?? 99) <= 1 && used === 2, `then a fresh copy: ${r4.cf}, age ${r4.headers.age}, ${used} requests to the server in all`)
  edge.purge('/exam')
  const r5 = await get('/exam/end-term')
  check(r5.cf === 'MISS', `after a purge of /exam: ${r5.cf}`)
  await edge.close()
}

// ------------------------------------------------------------------------------------------------------------------------
group('\ncontrol: WITHOUT the Caddy guard the mix-up is real (this is what the guard is for)')
{
  const edge = await startEdge({ origin: { host: '127.0.0.1', port: ORIGIN }, port: EDGE_PORT + 3, stage: 2 })
  const get = (path: string, headers: Record<string, string> = {}) => raw(EDGE_PORT + 3, path, headers)
  const hash = await hashFor('/exam/quiz-2', RSC_PREFETCH)
  const poison = await get(`/exam/quiz-2?_rsc=${hash}`)
  const victim = await get(`/exam/quiz-2?_rsc=${hash}`, RSC_PREFETCH)
  check(isHtml(victim) && victim.cf === 'HIT', `a visitor's navigation request was answered with the whole page (${victim.ct.split(';')[0]}, ${victim.cf}): the attack works without the guard`, `poison ${poison.cf} ${poison.ct}; victim ${victim.cf} ${victim.ct}`)
  await edge.close()
}

// ------------------------------------------------------------------------------------------------------------------------
group('\nthe origin lock and the blocked-address rule are as strict as before the cache policy was added')
{
  const base = localCaddyfile(readFileSync(REAL_CADDYFILE, 'utf8'), { port: 18086, upstream: ORIGIN, pool })
  const variants: Array<[string, string]> = [
    // Loopback counts as an outsider: this is what a direct connection to the server's address looks like.
    ['a direct connection (origin lock)', base.replace(/(@bypass not remote_ip )127\.0\.0\.1\/8 ::1 62\.72\.29\.5 /, '$1')],
    // The blocked address is set to this machine's.
    ['the blocked address', base.replace('@scraper header X-Real-IP 122.176.158.89', '@scraper header X-Real-IP 127.0.0.1')],
  ]
  for (const [label, text] of variants) {
    check(text !== base, `${label}: the test copy differs from the real file`)
    const file = join(work, `Caddyfile.${label.replace(/\W+/g, '-')}`)
    writeFileSync(file, text)
    const proc = spawn(CADDY_BIN, ['run', '--config', file, '--adapter', 'caddyfile'], { stdio: 'ignore' })
    children.push(proc)
    await waitFor(18086)
    for (const path of ['/pyq/java', `/_next/static/chunks/${OLD_CHUNK}`, '/pyq/java?_rsc=copied-hash', '/api/me', '/exam/end-term']) {
      const r = await raw(18086, path)
      check(r.status === 403, `${label}: ${path.padEnd(48)} ${r.status}`)
    }
    proc.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 600))
  }
}

// ------------------------------------------------------------------------------------------------------------------------
group('\nthe apply and purge tools, against a pretend Cloudflare API (your real account is never contacted)')
{
  interface FakeRule {
    id?: string
    ref?: string
    description?: string
    expression: string
    action: string
    action_parameters?: unknown
    enabled?: boolean
  }
  const zone = { rules: null as FakeRule[] | null, purges: [] as unknown[], reject: false, calls: [] as string[] }
  const api = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      }
      zone.calls.push(`${req.method} ${req.url}`)
      if (req.headers.authorization !== 'Bearer test-token') return json(403, { success: false, errors: [{ code: 9109, message: 'Invalid access token' }] })
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null
      if (req.url === '/zones/zone123/rulesets/phases/http_request_cache_settings/entrypoint') {
        if (req.method === 'GET') return zone.rules === null ? json(404, { success: false, errors: [{ code: 10003, message: 'could not find entrypoint ruleset' }] }) : json(200, { success: true, result: { id: 'rs1', rules: zone.rules } })
        if (req.method === 'PUT') {
          if (zone.reject) return json(400, { success: false, errors: [{ code: 20217, message: 'invalid expression' }] })
          const rules = (body.rules as FakeRule[]).map((rule, at) => ({ enabled: true, ...rule, id: rule.id ?? `rule${at}-${Math.random().toString(36).slice(2, 6)}` }))
          if (rules.length > 10 || rules.some((r) => r.action !== 'set_cache_settings' && r.action !== 'bypass')) return json(400, { success: false, errors: [{ code: 1, message: 'bad rules' }] })
          zone.rules = rules
          return json(200, { success: true, result: { id: 'rs1', rules } })
        }
      }
      if (req.url === '/zones/zone123/purge_cache' && req.method === 'POST') {
        zone.purges.push(body)
        return json(200, { success: true, result: { id: 'purge1' } })
      }
      json(404, { success: false, errors: [{ message: `no such call ${req.method} ${req.url}` }] })
    })
  })
  const held = (): FakeRule[] | null => zone.rules
  await new Promise<void>((resolve) => api.listen(18998, '127.0.0.1', resolve))

  const run = (script: string, args: string[], extra: Record<string, string> = {}) =>
    new Promise<{ code: number; out: string }>((resolve) => {
      const child = spawn('npx', ['tsx', `scripts/cloudflare/${script}.mts`, ...args], {
        env: { ...process.env, CLOUDFLARE_API_BASE: 'http://127.0.0.1:18998', CLOUDFLARE_CACHE_TOKEN: 'test-token', CLOUDFLARE_PURGE_TOKEN: 'test-token', CLOUDFLARE_ZONE_ID: 'zone123', EDGE_LIVE_BASE: `http://127.0.0.1:${CADDY_PORT}`, ...extra },
        stdio: 'pipe',
      })
      let out = ''
      child.stdout.on('data', (d) => (out += d))
      child.stderr.on('data', (d) => (out += d))
      child.on('exit', (code) => resolve({ code: code ?? 1, out }))
    })

  const backups = new URL('../../deploy/cloudflare/backups/', import.meta.url)
  const { readdirSync, existsSync } = await import('node:fs')
  const existingBackups = new Set(existsSync(backups) ? readdirSync(backups) : [])

  // Nothing is ever sent without --apply.
  let r = await run('apply', ['--stage=1'])
  check(r.code === 0 && held() === null && !zone.calls.some((c) => c.startsWith('PUT')), 'a dry run changes nothing and says so', r.out.slice(-200))
  check(/Dry run only/.test(r.out) && /\+ add\s+qs-cache-public-pages/.test(r.out), 'the dry run lists what it would add')

  // Stage 0, applied.
  r = await run('apply', ['--stage=0', '--apply'])
  check(r.code === 0 && held()?.length === 1 && held()![0].ref === 'qs-cache-canary', 'stage 0 puts one canary rule on the zone', r.out.slice(-300))
  check(/read back exactly as sent/.test(r.out), 'it reads the rules back and finds them as sent')
  const newBackups = readdirSync(backups).filter((f) => !existingBackups.has(f))
  check(newBackups.length === 1, `it saved the zone's earlier rules first (${newBackups.join(', ')})`)

  // Stage 1 replaces, never duplicates.
  r = await run('apply', ['--stage=1', '--apply'])
  check(r.code === 0 && held()?.length === 3 && held()!.every((x) => x.ref?.startsWith('qs-cache-')) && held()!.at(-1)?.ref === 'qs-cache-never', 'stage 1 replaces the canary with three rules, the "never" rule last', JSON.stringify(held()?.map((x) => x.ref)))

  // Somebody else's rule is protected.
  const foreign: FakeRule = { id: 'dash1', description: 'a rule made in the dashboard', expression: '(http.host eq "quizspace.unknowniitians.com")', action: 'set_cache_settings', action_parameters: { cache: true } }
  zone.rules = [foreign]
  r = await run('apply', ['--stage=1', '--apply'])
  check(r.code === 1 && held()!.length === 1 && /did not make/.test(r.out), 'a rule it did not make stops it, and nothing is changed', r.out.slice(-300))
  r = await run('apply', ['--stage=1', '--apply', '--keep-others'])
  check(r.code === 0 && held()!.length === 4 && held()![0].id === 'dash1' && held()!.at(-1)?.ref === 'qs-cache-never', 'with --keep-others the other rule stays first and ours follow', JSON.stringify(held()?.map((x) => x.id ?? x.ref)))

  // Rollback.
  r = await run('apply', ['--remove', '--apply', '--keep-others'])
  check(r.code === 0 && held()!.length === 1 && held()![0].id === 'dash1', '--remove takes only our rules away', JSON.stringify(held()?.map((x) => x.id ?? x.ref)))

  // Refusals by the API, and a wrong token.
  zone.rules = []
  zone.reject = true
  r = await run('apply', ['--stage=1', '--apply'])
  check(r.code === 1 && /refused/.test(r.out) && held()!.length === 0, 'when Cloudflare refuses, the tool says nothing was changed', r.out.slice(-200))
  zone.reject = false
  r = await run('apply', ['--stage=1', '--apply'], { CLOUDFLARE_CACHE_TOKEN: 'wrong' })
  check(r.code === 1 && /Could not read/.test(r.out), 'a wrong token stops it at the first read', r.out.slice(-200))
  r = await run('apply', ['--stage=1', '--apply'], { CLOUDFLARE_CACHE_TOKEN: '', CLOUDFLARE_API_TOKEN: '' })
  check(r.code === 2 && /No token/.test(r.out), 'no token at all is said plainly')

  // The preflight reads the live site: here the real Caddy chain, then a site with no cache policy.
  zone.rules = null
  r = await run('apply', ['--stage=2'])
  check(r.code === 0 && /preflight: the live site has the cache policy \(errors are no-store, a navigation hash without its header is redirected to the clean address\)/.test(r.out), 'stage 2 preflight passes against the production Caddy file', r.out.slice(-300))
  r = await run('apply', ['--stage=1', '--apply'], { EDGE_LIVE_BASE: `http://127.0.0.1:${ORIGIN}` })
  check(r.code === 1 && /Preflight failed/.test(r.out) && held() === null, 'against a site without the cache policy it refuses before changing anything', r.out.slice(-250))
  r = await run('apply', ['--stage=2'], { EDGE_LIVE_BASE: `http://127.0.0.1:${ORIGIN}` })
  check(r.code === 1 && /Preflight failed/.test(r.out), 'stage 2 is refused too when the policy is missing')
  r = await run('apply', ['--stage=0', '--apply'], { EDGE_LIVE_BASE: `http://127.0.0.1:${ORIGIN}` })
  check(r.code === 0 && held()?.length === 1, 'stage 0 (one page) does not need the policy, as designed')

  // Purge.
  r = await run('purge', ['--everything'])
  check(r.code === 0 && zone.purges.length === 0 && /DRY RUN/.test(r.out), 'a purge dry run sends nothing')
  r = await run('purge', ['--everything', '--apply'])
  check(r.code === 0 && JSON.stringify(zone.purges.at(-1)) === '{"purge_everything":true}', 'purge everything')
  r = await run('purge', ['--prefix=/pyq/java,/exam', '--apply'])
  check(r.code === 0 && JSON.stringify(zone.purges.at(-1)) === `{"prefixes":["${HOST}/pyq/java","${HOST}/exam"]}`, 'purge by prefix', JSON.stringify(zone.purges.at(-1)))
  r = await run('purge', ['--files=https://www.unknowniitians.com/x', '--apply'])
  check(r.code === 2 && /must be a full/.test(r.out) && zone.purges.length === 2, 'a purge of another site is refused before it is sent')
  r = await run('purge', ['--apply'])
  check(r.code === 2 && /exactly one/.test(r.out), 'a purge must say what to purge')

  for (const file of readdirSync(backups)) if (!existingBackups.has(file)) rmSync(new URL(file, backups))
  api.close()
}

// ------------------------------------------------------------------------------------------------------------------------
group('\nthe static pool script (deploy/vps/static-pool.sh), on a throwaway folder')
{
  const { spawnSync } = await import('node:child_process')
  const { existsSync, utimesSync, statSync } = await import('node:fs')
  const root = join(work, 'srv')
  const release = (name: string, files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(root, 'releases', name, '.next', 'static', ...file.split('/').slice(0, -1)), { recursive: true })
      writeFileSync(join(root, 'releases', name, '.next', 'static', file), text)
    }
  }
  const poolDir = join(work, 'srv-pool')
  const pooled = (file: string) => join(poolDir, '_next', 'static', file)
  const run = (name: string) => spawnSync('bash', ['deploy/vps/static-pool.sh', name], { env: { ...process.env, ROOT: root, POOL: poolDir }, encoding: 'utf8' })

  release('r1', { 'chunks/a-111.js': 'one', 'chunks/shared-999.js': 'same', 'media/font-abc.woff2': 'font', 'BUILD1/_buildManifest.js': 'm1' })
  let result = run('r1')
  check(result.status === 0 && existsSync(pooled('chunks/a-111.js')) && existsSync(pooled('media/font-abc.woff2')) && /4 new/.test(result.stdout), `first release: ${result.stdout.trim()}`, result.stderr)

  release('r2', { 'chunks/b-222.js': 'two', 'chunks/shared-999.js': 'same', 'BUILD2/_buildManifest.js': 'm2' })
  result = run('r2')
  check(result.status === 0 && existsSync(pooled('chunks/a-111.js')) && existsSync(pooled('chunks/b-222.js')) && /2 new/.test(result.stdout), `second release adds its own and keeps the first's: ${result.stdout.trim()}`)
  result = run('r2')
  check(result.status === 0 && /0 new/.test(result.stdout), `running it again adds nothing: ${result.stdout.trim()}`)

  // A file no release has used for 40 days goes; one still in use stays even though its first copy was long ago.
  const forty = new Date(Date.now() - 40 * 86400_000)
  utimesSync(pooled('chunks/a-111.js'), forty, forty)
  utimesSync(pooled('chunks/shared-999.js'), forty, forty)
  result = run('r2')
  check(!existsSync(pooled('chunks/a-111.js')), 'a file unused for 40 days is removed')
  check(existsSync(pooled('chunks/shared-999.js')) && Date.now() - statSync(pooled('chunks/shared-999.js')).mtimeMs < 60_000, 'a file the current release still uses is kept, its clock restarted')
  check(run('missing-release').status === 1, 'a release that was never built is an error, not a silent success')
  const mode = statSync(pooled('chunks/b-222.js')).mode & 0o044
  check(mode === 0o044, 'the files are readable by Caddy, which runs as another user')
}

stopAll()
rmSync(work, { recursive: true, force: true })
console.log(`\n${failed === 0 ? 'ALL PASSED' : 'FAILED'}: ${passed} checks passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
