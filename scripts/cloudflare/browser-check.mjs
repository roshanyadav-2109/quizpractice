/**
 * Browses the site through the local chain (scripts/cloudflare/stack.mts) with a real browser, as two separate visitors one after the
 * other, and reports what the cache did. Needs `playwright-core` and a Chromium (neither is a dependency of the site):
 *
 *   npm i --no-save playwright-core
 *   CHROME=/path/to/chromium npx tsx scripts/cloudflare/stack.mts --stage=2     (another terminal)
 *   CHROME=/path/to/chromium node scripts/cloudflare/browser-check.mjs [--base=http://127.0.0.1:14000] [--stage=2]
 *
 * What it asserts:
 *   - nothing legitimate is ever refused (no 4xx on the way, in particular none on a navigation request);
 *   - clicking links is still client-side navigation (the page's JavaScript state survives; no full reload sneaks in);
 *   - no console errors, no failed requests;
 *   - the second visitor is served from the cache for the public pages (and, in stage 2, their navigation payloads) and for none of
 *     the private ones.
 */
import { chromium } from 'playwright-core'

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
const BASE = arg('base', 'http://127.0.0.1:14000')
const STAGE = Number(arg('stage', '2'))
const EXE = process.env.CHROME
if (!EXE) {
  console.error('Set CHROME to the path of a Chromium / Chrome for Testing executable.')
  process.exit(2)
}

let failed = 0
const check = (ok, name, detail = '') => {
  if (!ok) failed++
  console.log(`  ${ok ? '✔' : '✖'} ${name}${!ok && detail ? `\n      ${detail}` : ''}`)
}

const browser = await chromium.launch({ executablePath: EXE })

async function visit(label) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  await page.addInitScript(() => {
    try {
      localStorage.setItem('qs-music-promo', '1')
      localStorage.setItem('qs-music-hint', '1')
    } catch {}
  })
  const log = { responses: [], errors: [], failures: [] }
  page.on('response', (res) => {
    const url = new URL(res.url())
    const req = res.request()
    const kind = url.search.includes('_rsc=') ? 'rsc' : req.resourceType() === 'document' ? 'document' : url.pathname.startsWith('/api/') ? 'api' : url.pathname.startsWith('/_next/') ? 'asset' : 'other'
    log.responses.push({ kind, path: url.pathname + (kind === 'rsc' ? '?_rsc' : ''), status: res.status(), cf: res.headers()['cf-cache-status'] ?? '' })
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') log.errors.push(msg.text().slice(0, 200))
  })
  page.on('pageerror', (error) => log.errors.push(String(error).slice(0, 200)))
  // A prefetch the browser itself cancels when the visitor clicks away is normal, not a failure.
  page.on('requestfailed', (req) => {
    if (req.failure()?.errorText !== 'net::ERR_ABORTED') log.failures.push(`${req.method()} ${req.url().slice(0, 100)} ${req.failure()?.errorText}`)
  })

  const settle = () => page.waitForLoadState('networkidle').catch(() => {})
  const clickLink = async (href) => {
    await page.evaluate(() => {
      window.__stay = (window.__stay ?? 0) + 1
    })
    const before = await page.evaluate(() => window.__stay)
    await page.locator(`a[href="${href}"]`).first().click()
    await page.waitForURL((url) => url.pathname === href || url.pathname + url.search === href, { timeout: 15000 })
    await settle()
    const after = await page.evaluate(() => window.__stay)
    return after === before // the page's JavaScript state survived: it was a client-side navigation
  }

  console.log(`\n${label}`)
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
  check((await page.title()).includes('Quiz Space'), 'the home page renders from the chain')
  // Client-side navigation through public pages.
  const hops = ['/exam/end-term', '/pyq/software-testing', '/pyq/software-testing/end-term', '/pyq/software-testing/end-term/13-sep-2026-1']
  let from = '/'
  for (const href of hops) {
    // Find a link to it on the current page, otherwise go by the address bar.
    const present = (await page.locator(`a[href="${href}"]`).count()) > 0
    if (present) {
      const stayed = await clickLink(href)
      check(stayed, `clicking to ${href} from ${from} stayed a client-side navigation`)
    } else {
      await page.goto(`${BASE}${href}`, { waitUntil: 'networkidle' })
    }
    check((await page.locator('h1').first().textContent().catch(() => '')).length > 3, `${href} shows its heading`)
    from = href
  }
  // Private pages by address.
  for (const href of ['/papers', '/subjects', '/search?q=java']) {
    const response = await page.goto(`${BASE}${href}`, { waitUntil: 'networkidle' })
    const text = (await page.locator('main').first().innerText().catch(() => '')) || (await page.locator('body').innerText())
    check(response?.status() === 200 && text.length > 100, `${href} renders (${text.length} characters of text)`)
  }
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  await context.close()
  return log
}

const summarise = (responses) => {
  const table = {}
  for (const r of responses) {
    const key = `${r.kind}:${r.cf || '-'}`
    table[key] = (table[key] ?? 0) + 1
  }
  return table
}

const first = await visit('first visitor (fills the cache)')
const second = await visit('second visitor (a different browser profile)')

console.log('\nwhat the first visitor got  ', summarise(first.responses))
console.log('what the second visitor got ', summarise(second.responses))

for (const [name, log] of [['first', first], ['second', second]]) {
  const refused = log.responses.filter((r) => r.status >= 400 && r.status !== 404)
  const rscRefused = log.responses.filter((r) => r.kind === 'rsc' && r.status >= 400)
  check(rscRefused.length === 0, `${name} visitor: no navigation request was refused`, JSON.stringify(rscRefused.slice(0, 3)))
  check(refused.length === 0, `${name} visitor: nothing legitimate answered with an error`, JSON.stringify(refused.slice(0, 3)))
  check(log.errors.length === 0, `${name} visitor: no console errors`, log.errors.slice(0, 3).join(' | '))
  check(log.failures.length === 0, `${name} visitor: no failed requests`, log.failures.slice(0, 3).join(' | '))
}

const docHits = second.responses.filter((r) => r.kind === 'document' && r.cf === 'HIT').map((r) => r.path)
check(docHits.length >= 3, `second visitor: public page documents from the cache (${docHits.length}: ${docHits.slice(0, 5).join(', ')})`)
const privateKept = [...first.responses, ...second.responses].filter((r) => /^\/(papers|subjects|search|api\/me)/.test(r.path) && (r.cf === 'HIT' || r.cf === 'MISS'))
check(privateKept.length === 0, 'no private page or API answer was ever kept', JSON.stringify(privateKept.slice(0, 3)))
const rscHits = second.responses.filter((r) => r.kind === 'rsc' && r.cf === 'HIT').length
if (STAGE === 2) check(rscHits > 0, `stage 2: the second visitor's navigation payloads came from the cache (${rscHits})`)
else check(rscHits === 0, 'stage 1: no navigation payload is ever kept')

await browser.close()
console.log(`\n${failed === 0 ? 'ALL PASSED' : `${failed} FAILED`}`)
process.exit(failed === 0 ? 0 : 1)
