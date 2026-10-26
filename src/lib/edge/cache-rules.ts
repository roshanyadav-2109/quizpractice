/**
 * What Cloudflare may keep a copy of, written once and used three ways: turned into the Cache Rules payload Cloudflare takes
 * (`toCloudflare`), run as a local model of those rules (`decide`, used by the edge simulator and the tests), and read by people
 * (deploy/cloudflare/README.md). Nothing here talks to Cloudflare.
 *
 * The rules follow one principle: **Cloudflare stores a response only when this site's own server says it may** (a
 * `Cache-Control` with `s-maxage` or a positive `max-age`, and not `private`, `no-store` or `no-cache`). The rules only decide
 * which addresses are *eligible* to be asked; the answer comes from the page. Next.js already marks every page correctly: the
 * public pages that are the same for everyone send `s-maxage`, anything that reads a visitor's session sends
 * `private, no-store`. So a page that starts to depend on the visitor can never be stored by mistake.
 *
 * Cloudflare combines every matching cache rule and, for a setting that two rules both set, the LAST one wins. So the order
 * matters: the eligibility rules come first and the "never" rule after them.
 *
 * Three stages, so the change can be rolled out, and taken back, one step at a time:
 *   0  one canary page (/about), to prove Cloudflare keeps an HTML page on this plan before anything wider.
 *   1  the public pages, the sitemaps and the song search, plus the "never" rule.
 *   2  also the Next.js navigation payloads (`?_rsc=`). These need the origin guard in deploy/vps/quizspace.caddy first.
 */

export const HOST = 'quizspacee.com'

export type Stage = 0 | 1 | 2

/** A condition on a request, small enough to be written as a Cloudflare expression and run locally with the same meaning. */
export type Match =
  | { t: 'host'; v: string }
  | { t: 'pathEq'; v: readonly string[]; ci?: boolean }
  | { t: 'pathStarts'; v: readonly string[]; ci?: boolean }
  | { t: 'queryHas'; v: string }
  | { t: 'queryRaw'; v: string }
  | { t: 'and'; v: readonly Match[] }
  | { t: 'or'; v: readonly Match[] }
  | { t: 'not'; v: Match }

export type Action =
  /** Eligible to be stored. The edge lifetime is the page's own Cache-Control; with none, it is not stored. */
  | { kind: 'cache'; armor: boolean }
  | { kind: 'bypass' }

export interface Rule {
  id: string
  description: string
  when: Match
  then: Action
}

const host: Match = { t: 'host', v: HOST }
const and = (...v: Match[]): Match => ({ t: 'and', v })
const or = (...v: Match[]): Match => ({ t: 'or', v })
const not = (v: Match): Match => ({ t: 'not', v })
const pathEq = (...v: string[]): Match => ({ t: 'pathEq', v })
const pathStarts = (...v: string[]): Match => ({ t: 'pathStarts', v })

/** The public page families whose HTML (and navigation payload) is the same for every visitor. */
export const PUBLIC_PAGE_PREFIXES = ['/pyq/', '/exam/', '/program/', '/year/'] as const
export const PUBLIC_PAGE_EXACT = ['/', '/about', '/mock-test', '/quiz-practice', '/answer-key', '/oppe'] as const
// Not /privacy, /terms or /refunds: they are built once and sent with s-maxage of a year, which a cache would keep for a year; they get almost no
// traffic, so leaving them out costs nothing.
/** Machine-read files. */
export const PUBLIC_FILE_EXACT = ['/sitemap.xml', '/llms.txt', '/llms-full.txt'] as const
const PUBLIC_FILE_PREFIXES = ['/sitemaps/'] as const

/**
 * Areas that are private, personal, protective or only for staff. Nothing in them is ever stored, whatever they send. Matched
 * without regard to capitals, so `/ADMIN` is not a way round it.
 */
export const NEVER_CACHE_PREFIXES = [
  '/api/',
  '/admin',
  '/teach',
  '/dashboard',
  '/mistakes',
  '/result',
  '/practice',
  '/paper', // /paper/<id> and /papers
  '/search',
  '/auth',
  '/login',
  '/all-questions', // the hidden link that bans a script: every request must reach the server and its log
  '/csp-report',
  '/course',
  '/browse',
  '/subjects',
  '/demo-blocked',
  '/print',
  '/subject',
] as const

/** The one thing under /api/ that is public and may be stored. */
export const PUBLIC_API = '/api/music/search'

const publicPages = or(
  pathEq(...PUBLIC_PAGE_EXACT, ...PUBLIC_FILE_EXACT),
  pathStarts(...PUBLIC_PAGE_PREFIXES, ...PUBLIC_FILE_PREFIXES),
)

/** A private area, not counting the one public API. */
const privateArea: Match = and({ t: 'pathStarts', v: NEVER_CACHE_PREFIXES, ci: true }, not(pathEq(PUBLIC_API)))

/**
 * Anything with `rsc` in its query, in any capitals (and the percent-encoded spelling of `_rsc` still contains it). Next.js puts
 * `?_rsc=<hash>` on its navigation and prefetch requests. A page request that borrows such a hash could be stored under the
 * key real navigation uses, so in stages 0 and 1 nothing of the kind is stored.
 */
const hasRscParam: Match = { t: 'queryHas', v: 'rsc' }

const canary: Rule = {
  id: 'canary',
  description: 'Stage 0 only: keep one public page (/about) at the edge, to prove HTML caching works before anything wider.',
  when: and(host, pathEq('/about'), not(hasRscParam)),
  then: { kind: 'cache', armor: true },
}

const publicPagesRule: Rule = {
  id: 'public-pages',
  description: 'Public pages, sitemaps and llms files (never with rsc in the query): stored when the server says they may be (s-maxage).',
  when: and(host, publicPages, not(hasRscParam)),
  then: { kind: 'cache', armor: true },
}

// Not /_next/image: its answer depends on the browser (WebP for one, PNG for another, "Vary: Accept") and Cloudflare ignores Vary, so
// whoever asked first would decide the format for everybody. Its requests are not even in the access log, so the gain is unmeasured.

const musicSearch: Rule = {
  id: 'music-search',
  description: 'Song search answers (public JSON, max-age=300).',
  when: and(host, pathEq(PUBLIC_API)),
  then: { kind: 'cache', armor: false },
}

const neverStage1: Rule = {
  id: 'never',
  description: 'Never stored: private areas, the trap, the APIs, and anything with _rsc in its query.',
  when: and(host, or(privateArea, hasRscParam)),
  then: { kind: 'bypass' },
}

/** Stage 2 lets the public families' navigation payloads through, so the `_rsc` clause goes from this rule. */
const neverStage2: Rule = {
  id: 'never',
  description: 'Never stored: private areas, the trap and the APIs.',
  when: and(host, privateArea),
  then: { kind: 'bypass' },
}

const publicRsc: Rule = {
  id: 'public-rsc',
  description: 'Stage 2: the navigation payloads (?_rsc=) of the public page families, keyed by their full URL. Only the exact, lower-case parameter.',
  when: and(host, { t: 'queryRaw', v: '_rsc=' }, or(pathEq(...PUBLIC_PAGE_EXACT), pathStarts(...PUBLIC_PAGE_PREFIXES))),
  then: { kind: 'cache', armor: false },
}

/** The rules in force at a stage, in the order Cloudflare must read them (later wins). */
export function rulesForStage(stage: Stage): Rule[] {
  if (stage === 0) return [canary]
  const eligible = [publicPagesRule, musicSearch]
  if (stage === 1) return [...eligible, neverStage1]
  return [...eligible, neverStage2, publicRsc]
}

// ---------------------------------------------------------------------------------------------------------------------
// Cloudflare's expression language

const quote = (text: string) => JSON.stringify(text)

/** The Cloudflare expression for a condition. */
export function expressionOf(match: Match): string {
  switch (match.t) {
    case 'host':
      return `(http.host eq ${quote(match.v)})`
    case 'pathEq': {
      const field = match.ci ? 'lower(http.request.uri.path)' : 'http.request.uri.path'
      return match.v.length === 1 ? `(${field} eq ${quote(match.v[0])})` : `(${field} in {${match.v.map(quote).join(' ')}})`
    }
    case 'pathStarts': {
      const field = match.ci ? 'lower(http.request.uri.path)' : 'http.request.uri.path'
      const parts = match.v.map((prefix) => `starts_with(${field}, ${quote(prefix)})`)
      return parts.length === 1 ? parts[0] : `(${parts.join(' or ')})`
    }
    case 'queryHas':
      return `(lower(http.request.uri.query) contains ${quote(match.v)})`
    case 'queryRaw':
      return `(http.request.uri.query contains ${quote(match.v)})`
    case 'and':
      return `(${match.v.map(expressionOf).join(' and ')})`
    case 'or':
      return `(${match.v.map(expressionOf).join(' or ')})`
    case 'not':
      return `(not ${expressionOf(match.v)})`
  }
}

/** A Cloudflare cache rule, in the shape of the Rulesets API (phase http_request_cache_settings). */
export interface CloudflareRule {
  ref: string
  description: string
  expression: string
  action: 'set_cache_settings'
  action_parameters: Record<string, unknown>
  enabled: true
}

export const MANAGED_TAG = '[managed by scripts/cloudflare, do not edit by hand]'

export function toCloudflare(rules: readonly Rule[]): { rules: CloudflareRule[] } {
  return {
    rules: rules.map((rule) => ({
      ref: `qs-cache-${rule.id}`,
      description: `${rule.description} ${MANAGED_TAG}`,
      expression: expressionOf(rule.when),
      action: 'set_cache_settings' as const,
      action_parameters:
        rule.then.kind === 'bypass'
          ? { cache: false }
          : {
              cache: true,
              // "Use cache-control header if present, bypass cache if not": the page decides, never this rule.
              edge_ttl: { mode: 'bypass_by_default' },
              browser_ttl: { mode: 'respect_origin' },
              ...(rule.then.armor ? { cache_key: { cache_deception_armor: true } } : {}),
            },
      enabled: true as const,
    })),
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// A local model of the rules

export interface RequestFacts {
  host: string
  /** The path as received, not decoded. */
  path: string
  /** The query string without the "?". */
  query: string
}

function holds(match: Match, request: RequestFacts): boolean {
  switch (match.t) {
    case 'host':
      return request.host === match.v
    case 'pathEq': {
      const path = match.ci ? request.path.toLowerCase() : request.path
      return match.v.includes(path)
    }
    case 'pathStarts': {
      const path = match.ci ? request.path.toLowerCase() : request.path
      return match.v.some((prefix) => path.startsWith(prefix))
    }
    case 'queryHas':
      return request.query.toLowerCase().includes(match.v)
    case 'queryRaw':
      return request.query.includes(match.v)
    case 'and':
      return match.v.every((part) => holds(part, request))
    case 'or':
      return match.v.some((part) => holds(part, request))
    case 'not':
      return !holds(match.v, request)
  }
}

export interface Decision {
  /** Whether the response may be stored as far as these rules go (the page still has the last word). */
  eligible: boolean
  /** Ask for the cache-key protection against a mismatched file extension. */
  armor: boolean
  /** The ids of the rules that matched, in order. */
  matched: string[]
}

/** What the rules at a stage say about a request: every matching rule applies in order, the last winning on each setting. */
export function decide(rules: readonly Rule[], request: RequestFacts): Decision {
  let eligible = false
  let armor = false
  const matched: string[] = []
  for (const rule of rules) {
    if (!holds(rule.when, request)) continue
    matched.push(rule.id)
    if (rule.then.kind === 'bypass') {
      eligible = false
    } else {
      eligible = true
      armor = rule.then.armor
    }
  }
  return { eligible, armor, matched }
}

// ---------------------------------------------------------------------------------------------------------------------
// What the page's own Cache-Control permits, as Cloudflare reads it

export interface Storable {
  storable: boolean
  /** Seconds the edge would keep it, when storable. */
  ttl: number
  reason: string
}

/**
 * Whether Cloudflare would store a response given its headers, in the "use cache-control if present, bypass cache if not"
 * mode, and for how long. Follows Cloudflare's documented default behaviour: not stored when Cache-Control says `private`,
 * `no-store`, `no-cache` or `max-age=0`, or when there is a Set-Cookie; `s-maxage` beats `max-age`.
 */
export function storableFrom(headers: { cacheControl?: string | null; setCookie?: boolean }): Storable {
  if (headers.setCookie) return { storable: false, ttl: 0, reason: 'Set-Cookie' }
  const cc = (headers.cacheControl ?? '').toLowerCase()
  if (!cc) return { storable: false, ttl: 0, reason: 'no Cache-Control' }
  const directives = cc.split(',').map((part) => part.trim())
  for (const bad of ['private', 'no-store', 'no-cache']) {
    if (directives.includes(bad)) return { storable: false, ttl: 0, reason: bad }
  }
  const seconds = (name: string) => {
    const found = directives.find((part) => part.startsWith(`${name}=`))
    const value = found ? Number(found.slice(name.length + 1)) : NaN
    return Number.isFinite(value) ? value : undefined
  }
  const shared = seconds('s-maxage')
  const own = seconds('max-age')
  const ttl = shared ?? own
  if (ttl === undefined) return { storable: false, ttl: 0, reason: 'no lifetime' }
  if (ttl <= 0) return { storable: false, ttl: 0, reason: 'zero lifetime' }
  return { storable: true, ttl, reason: shared !== undefined ? 's-maxage' : 'max-age' }
}
