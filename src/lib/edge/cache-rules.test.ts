import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import {
  HOST,
  NEVER_CACHE_PREFIXES,
  PUBLIC_API,
  decide,
  expressionOf,
  rulesForStage,
  storableFrom,
  toCloudflare,
  type Stage,
} from './cache-rules'

const at = (stage: Stage, path: string, query = '', host = HOST) => decide(rulesForStage(stage), { host, path, query })

test('every rule is limited to this site, so the rest of the zone is never touched', () => {
  for (const stage of [0, 1, 2] as const) {
    for (const rule of toCloudflare(rulesForStage(stage)).rules) {
      assert.ok(rule.expression.startsWith('((http.host eq "quizspacee.com")'), `${stage}/${rule.ref}: ${rule.expression}`)
    }
  }
  assert.equal(at(1, '/pyq/java', '', 'www.unknowniitians.com').eligible, false)
  assert.equal(at(1, '/', '', 'unknowniitians.com').eligible, false)
})

test('the expressions stay inside what every Cloudflare plan accepts', () => {
  const allowedFields = new Set(['http.host', 'http.request.uri.path', 'http.request.uri.query'])
  const allowedWords = new Set(['and', 'or', 'not', 'eq', 'in', 'contains', 'starts_with', 'lower'])
  for (const stage of [0, 1, 2] as const) {
    const { rules } = toCloudflare(rulesForStage(stage))
    assert.ok(rules.length <= 10, 'the Free plan allows 10 cache rules')
    assert.equal(new Set(rules.map((r) => r.ref)).size, rules.length)
    for (const rule of rules) {
      assert.ok(rule.expression.length < 4000, `${rule.ref} is ${rule.expression.length} characters`)
      // Balanced brackets and braces, outside quoted strings.
      const bare = rule.expression.replace(/"(?:[^"\\]|\\.)*"/g, '""')
      let depth = 0
      for (const ch of bare) {
        if (ch === '(' || ch === '{') depth++
        if (ch === ')' || ch === '}') depth--
        assert.ok(depth >= 0, `${rule.ref}: closing before opening`)
      }
      assert.equal(depth, 0, `${rule.ref}: unbalanced`)
      // Only fields and words that exist on every plan: no regex, no header fields, no IP fields.
      for (const field of bare.match(/http\.[a-z_.]+/g) ?? []) assert.ok(allowedFields.has(field), `${rule.ref} uses ${field}`)
      const words = (bare.replace(/http\.[a-z_.]+/g, ' ').match(/[a-z_]+/g) ?? []).filter((word) => !allowedWords.has(word))
      assert.deepEqual(words, [], `${rule.ref} uses ${words.join(', ')}`)
    }
  }
})

test('stage 0 stores one page only', () => {
  assert.equal(at(0, '/about').eligible, true)
  for (const path of ['/', '/pyq/java', '/papers', '/about/x', '/api/me']) assert.equal(at(0, path).eligible, false, path)
  assert.equal(at(0, '/about', '_rsc=abc').eligible, false)
})

test('stage 1: the public families are eligible, the private areas never are', () => {
  for (const path of [
    '/',
    '/about',
    '/pyq/java',
    '/pyq/java/end-term',
    '/pyq/java/end-term/13-sep-2026-1',
    '/pyq/java/end-term/13-sep-2026-1/q3',
    '/exam/end-term',
    '/program/data-science/foundation',
    '/year/2026',
    '/sitemap.xml',
    '/sitemaps/papers.xml',
    '/llms.txt',
    PUBLIC_API,
  ]) {
    assert.equal(at(1, path).eligible, true, path)
  }
  for (const path of [
    '/privacy', // built once and sent with s-maxage of a year: left out on purpose
    '/terms',
    '/refunds',
    '/papers',
    '/paper/7ecde261-e36e-4184-947f-46dd163f814d',
    '/practice/7ecde261-e36e-4184-947f-46dd163f814d',
    '/subjects',
    '/search',
    '/dashboard',
    '/mistakes',
    '/result/abc',
    '/admin',
    '/admin/papers',
    '/teach',
    '/teach/q/1',
    '/login',
    '/auth/callback',
    '/all-questions',
    '/csp-report',
    '/browse',
    '/course/ds-101',
    '/api/me',
    '/api/solutions/1',
    '/api/attempts',
    '/api/payments/webhook',
    '/api/revalidate',
    '/demo-blocked',
    '/print/abc',
    '/subject/java',
  ]) {
    assert.equal(at(1, path).eligible, false, path)
  }
})

test('capital letters, doubled slashes and dot segments are no way round the private areas', () => {
  for (const path of ['/ADMIN', '/Admin/papers', '/Practice/abc', '/API/me', '/Api/solutions/1', '/PAPERS', '/Teach', '//admin', '/%61dmin']) {
    assert.equal(at(1, path).eligible, false, path)
  }
  // Not matched as a public page either, so these are not stored whatever the server answers.
  for (const path of ['//pyq/java', '/PYQ/java', '/pyq%2Fjava', '/pyq', '/yearbook', '/examx', '/programme']) {
    assert.equal(at(1, path).eligible, false, path)
  }
})

test('anything carrying _rsc is not stored in stages 0 and 1, in any spelling', () => {
  for (const query of ['_rsc=abc123', '_RSC=abc', '%5Frsc=abc', 'a=1&_rsc=x', '_rsc', 'x=_Rsc']) {
    for (const path of ['/', '/pyq/java', '/exam/end-term', '/year/2026', '/sitemap.xml', PUBLIC_API]) {
      assert.equal(at(1, path, query).eligible, false, `${path}?${query}`)
    }
  }
})

test('stage 2 stores public navigation payloads but still never a private one', () => {
  for (const path of ['/', '/pyq/java', '/pyq/java/end-term/13-sep-2026-1', '/exam/end-term', '/program/data-science', '/year/2026']) {
    assert.equal(at(2, path, '_rsc=abc').eligible, true, path)
  }
  for (const path of ['/papers', '/subjects', '/search', '/dashboard', '/practice/abc', '/paper/abc', '/admin', '/teach', '/login', '/api/me']) {
    assert.equal(at(2, path, '_rsc=abc').eligible, false, `${path} with _rsc`)
    assert.equal(at(2, path).eligible, false, path)
  }
})

test('stage 2 keeps only the exact lower-case parameter; every other spelling is left alone', () => {
  for (const query of ['_RSC=abc', '_Rsc=abc', '%5Frsc=abc', '_rsc', 'x=_Rsc']) {
    for (const path of ['/', '/pyq/java', '/exam/end-term']) assert.equal(at(2, path, query).eligible, false, `${path}?${query}`)
  }
  for (const query of ['_rsc=abc', 'a=1&_rsc=abc', '_rsc=a_b-C']) assert.equal(at(2, '/pyq/java', query).eligible, true, query)
  // In stage 2 a page request that is not a navigation request is still kept under its plain address.
  assert.equal(at(2, '/pyq/java', '').eligible, true)
})

test('the rules never touch static files, which Cloudflare already handles well', () => {
  for (const path of ['/_next/static/chunks/a.js', '/_next/image', '/art/exams/end-term.png', '/promo/home.jpg', '/favicon.ico', '/robots.txt', '/icon.png']) {
    assert.deepEqual(at(1, path).matched, [], path)
    assert.deepEqual(at(2, path).matched, [], path)
  }
})

test('payload shape: bypass says only cache:false; the rest follow the server, never override it', () => {
  const { rules } = toCloudflare(rulesForStage(1))
  const never = rules.find((r) => r.ref === 'qs-cache-never')
  assert.deepEqual(never?.action_parameters, { cache: false })
  for (const rule of rules.filter((r) => r.ref !== 'qs-cache-never')) {
    const p = rule.action_parameters as { cache: boolean; edge_ttl: { mode: string; default?: number }; browser_ttl: { mode: string } }
    assert.equal(p.cache, true)
    assert.equal(p.edge_ttl.mode, 'bypass_by_default')
    assert.equal(p.edge_ttl.default, undefined, 'no fixed lifetime anywhere')
    assert.equal(p.browser_ttl.mode, 'respect_origin')
  }
  // The "never" rule comes after every rule that makes something eligible: the last matching rule wins.
  assert.equal(rules.at(-1)?.ref, 'qs-cache-never')
  assert.equal(toCloudflare(rulesForStage(2)).rules.at(-1)?.ref, 'qs-cache-public-rsc')
})

test('expressions read as intended', () => {
  const stage1 = toCloudflare(rulesForStage(1)).rules
  assert.equal(stage1[1].expression, '((http.host eq "quizspacee.com") and (http.request.uri.path eq "/api/music/search"))')
  const never = stage1.at(-1)!.expression
  assert.ok(never.includes('starts_with(lower(http.request.uri.path), "/admin")'))
  assert.ok(never.includes('(not (http.request.uri.path eq "/api/music/search"))'))
  assert.ok(never.includes('(lower(http.request.uri.query) contains "rsc")'))
  assert.equal(expressionOf({ t: 'pathEq', v: ['/a', '/b'] }), '(http.request.uri.path in {"/a" "/b"})')
})

// ---- What a response may do, as Cloudflare reads it ---------------------------------------------------------------------

test('a response is stored only when the server allows it', () => {
  assert.deepEqual(storableFrom({ cacheControl: 's-maxage=900, stale-while-revalidate=31535100' }), { storable: true, ttl: 900, reason: 's-maxage' })
  assert.equal(storableFrom({ cacheControl: 'public, max-age=300' }).ttl, 300)
  assert.equal(storableFrom({ cacheControl: 'public, max-age=3600, s-maxage=21600' }).ttl, 21600, 's-maxage beats max-age')
  for (const cc of ['private, no-cache, no-store, max-age=0, must-revalidate', 'private, no-store', 'no-store', 'public, max-age=0', 's-maxage=0', '']) {
    assert.equal(storableFrom({ cacheControl: cc }).storable, false, cc)
  }
  assert.equal(storableFrom({ cacheControl: null }).storable, false)
  assert.equal(storableFrom({ cacheControl: 's-maxage=900', setCookie: true }).storable, false, 'a response that sets a cookie is never stored')
})

// ---- Every page and route in the app is accounted for -------------------------------------------------------------------

function routes(dir: string, base = dir): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      out.push(...routes(full, base))
    } else if (/^(page|route)\.(tsx|ts)$/.test(name) || /^(opengraph-image|sitemap)\.(tsx|ts)$/.test(name) || name === 'robots.ts') {
      const segments = relative(base, dir)
        .split(sep)
        .filter((segment) => segment && !/^\(.*\)$/.test(segment))
        .map((segment) => segment.replace(/^\[\.\.\.(.+)\]$/, 'x').replace(/^\[(.+)\]$/, 'x'))
      const file = /^(opengraph-image|sitemap)/.test(name) ? `/${[...segments, name.replace(/\.(tsx|ts)$/, '')].join('/')}` : `/${segments.join('/')}`
      out.push(file === '/' ? '/' : file.replace(/\/$/, ''))
    }
  }
  return out
}

test('every route in the app is either an expected public one or not stored: a new route is uncached unless it is added on purpose', () => {
  const found = [...new Set(routes(join(process.cwd(), 'src', 'app')))].sort()
  assert.ok(found.length > 40, 'the scan found the app')
  const eligible = found.filter((path) => at(1, path).eligible)
  // The public pages and files. A sample dynamic segment is `x`.
  assert.deepEqual(eligible, [
    '/',
    '/about',
    '/answer-key',
    '/api/music/search',
    '/exam/x',
    '/exam/x/opengraph-image',
    '/exam/x/x',
    '/llms-full.txt',
    '/llms.txt',
    '/mock-test',
    '/oppe',
    '/program/x',
    '/program/x/x',
    '/program/x/x/x',
    '/pyq/x',
    '/pyq/x/guide',
    '/pyq/x/opengraph-image',
    '/pyq/x/x',
    '/pyq/x/x/opengraph-image',
    '/pyq/x/x/x',
    '/pyq/x/x/x/opengraph-image',
    '/pyq/x/x/x/x',
    '/quiz-practice',
    '/sitemap.xml',
    '/sitemaps/x',
    '/year/x',
  ])
  // Everything else, private or not, is simply not eligible (it falls back to Cloudflare's own default: not stored).
  for (const path of found.filter((p) => !eligible.includes(p))) assert.equal(at(1, path).eligible, false, path)
  // And every prefix on the "never" list names something that exists, so the list cannot rot unnoticed.
  // (/print and /subject are old addresses that next.config.ts and src/proxy.ts redirect: no route file of their own.)
  const redirectsOnly = ['/print', '/subject']
  for (const prefix of NEVER_CACHE_PREFIXES) {
    assert.ok(
      redirectsOnly.includes(prefix) || found.some((path) => path.toLowerCase().startsWith(prefix)),
      `no route starts with ${prefix}`,
    )
  }
})

test('the payload files in deploy/cloudflare/rules/ are what the code produces (run `npm run edge:rules` after a change)', () => {
  for (const stage of [0, 1, 2] as const) {
    const file = join(process.cwd(), 'deploy', 'cloudflare', 'rules', `stage${stage}.json`)
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), toCloudflare(rulesForStage(stage)), `stage${stage}.json is out of date`)
  }
})
