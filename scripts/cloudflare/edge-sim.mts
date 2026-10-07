/**
 * A small model of Cloudflare's cache, to stand in front of the site while testing on this machine. It applies the SAME rules
 * (src/lib/edge/cache-rules.ts) and the behaviour Cloudflare documents for them:
 *
 *   - a request is looked at only when a rule makes it eligible; otherwise it goes straight to the origin ("DYNAMIC");
 *   - what is stored, and for how long, is decided by the origin's own Cache-Control ("use cache-control if present, bypass
 *     cache if not"): not for `private`, `no-store`, `no-cache`, zero lifetime, or a Set-Cookie; `s-maxage` beats `max-age`;
 *   - the cache key is the whole URL including the query string, and `Vary` is ignored (Cloudflare ignores it too, apart from
 *     Accept-Encoding): which is exactly why a mismatched `?_rsc=` request is dangerous, and what the tests try to provoke;
 *   - `stale-while-revalidate`: after expiry the old copy is served once while a fresh one is fetched;
 *   - several requests for one missing URL at the same moment cause one request to the origin;
 *   - only GET and HEAD are ever stored.
 *
 * It is a model written from the documentation, not Cloudflare. It cannot say how the Free plan treats edge lifetimes below two
 * hours or whether an HTML page is kept on that plan at all: that is what the canary stage (stage 0) is for, on the real thing.
 */
import { createServer, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { HOST, decide, rulesForStage, storableFrom, type Rule, type Stage } from '../../src/lib/edge/cache-rules.ts'

export interface EdgeOptions {
  /** Where the origin (Caddy in front of the app) listens. */
  origin: { host: string; port: number }
  port: number
  stage: Stage
  /** The host name the rules are written for; every request is treated as being for it. */
  host?: string
  /** Seconds to cap every lifetime at: lets a test see expiry without waiting. */
  maxTtl?: number
  /** Use a different rule list (for tests of the rules themselves). */
  rules?: Rule[]
}

interface Entry {
  status: number
  headers: IncomingHttpHeaders
  body: Buffer
  storedAt: number
  ttl: number
  refreshing?: boolean
}

export interface EdgeStats {
  requests: number
  originRequests: number
  byStatus: Record<string, number>
}

/** Statuses Cloudflare keeps when the origin gives a lifetime. */
const KEEPS = new Set([200, 203, 206, 300, 301, 302, 307, 308, 404, 405, 410, 414, 451, 501])
const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailers', 'transfer-encoding', 'upgrade', 'host'])
const EXT_TYPES: Record<string, RegExp> = {
  xml: /xml/,
  txt: /^text\/plain/,
  js: /javascript/,
  css: /^text\/css/,
  json: /json/,
  png: /^image\/png/,
  jpg: /^image\/jpeg/,
  jpeg: /^image\/jpeg/,
  ico: /icon/,
  svg: /svg/,
  webp: /webp/,
}

export function startEdge(options: EdgeOptions): Promise<{ server: Server; stats: EdgeStats; cache: Map<string, Entry>; close: () => Promise<void>; purge: (prefix?: string) => number }> {
  const rules = options.rules ?? rulesForStage(options.stage)
  const host = options.host ?? HOST
  const cache = new Map<string, Entry>()
  const inflight = new Map<string, Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }>>()
  const stats: EdgeStats = { requests: 0, originRequests: 0, byStatus: {} }

  function fetchOrigin(req: IncomingMessage, body: Buffer): Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }> {
    stats.originRequests++
    return new Promise((resolve, reject) => {
      const headers: Record<string, string | string[]> = {}
      for (const [name, value] of Object.entries(req.headers)) if (value !== undefined && !HOP.has(name)) headers[name] = value
      headers.host = host
      headers['accept-encoding'] = 'identity'
      headers['x-forwarded-proto'] = 'https'
      const upstream = httpRequest({ ...options.origin, method: req.method, path: req.url, headers }, (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 502, headers: res.headers, body: Buffer.concat(chunks) }))
      })
      upstream.on('error', reject)
      upstream.end(body)
    })
  }

  function send(res: ServerResponse, req: IncomingMessage, status: number, headers: IncomingHttpHeaders, body: Buffer, cf: string, age?: number, matched?: string[]) {
    const out: Record<string, string | string[]> = {}
    for (const [name, value] of Object.entries(headers)) if (value !== undefined && !HOP.has(name) && name !== 'content-length') out[name] = value
    out['cf-cache-status'] = cf
    if (age !== undefined) out.age = String(age)
    if (matched) out['x-sim-rules'] = matched.join(',') || '-'
    out['content-length'] = String(body.length)
    res.writeHead(status, out)
    res.end(req.method === 'HEAD' ? undefined : body)
    stats.byStatus[cf] = (stats.byStatus[cf] ?? 0) + 1
  }

  function storableHere(path: string, armor: boolean, status: number, headers: IncomingHttpHeaders): boolean {
    if (!KEEPS.has(status)) return false
    const lifetime = storableFrom({ cacheControl: headers['cache-control'] as string | undefined, setCookie: headers['set-cookie'] !== undefined })
    if (!lifetime.storable) return false
    if (armor) {
      const last = path.split('/').pop() ?? ''
      const dot = last.lastIndexOf('.')
      if (dot > 0) {
        const wanted = EXT_TYPES[last.slice(dot + 1).toLowerCase()]
        if (wanted && !wanted.test(String(headers['content-type'] ?? '').toLowerCase())) return false
      }
    }
    return true
  }

  function lifetimeOf(headers: IncomingHttpHeaders): number {
    const ttl = storableFrom({ cacheControl: headers['cache-control'] as string | undefined }).ttl
    return options.maxTtl ? Math.min(ttl, options.maxTtl) : ttl
  }

  const server = createServer((req, res) => {
    stats.requests++
    const chunks: Buffer[] = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', async () => {
      const body = Buffer.concat(chunks)
      try {
        // Cloudflare is given the raw path and query, not a decoded or tidied copy.
        const raw = req.url ?? '/'
        const q = raw.indexOf('?')
        const path = q === -1 ? raw : raw.slice(0, q)
        const query = q === -1 ? '' : raw.slice(q + 1)
        const decision = decide(rules, { host, path, query })
        const key = `https://${host}${raw}`
        const cacheable = (req.method === 'GET' || req.method === 'HEAD') && decision.eligible

        if (!cacheable) {
          const origin = await fetchOrigin(req, body)
          return send(res, req, origin.status, origin.headers, origin.body, 'DYNAMIC', undefined, decision.matched)
        }

        const now = Date.now() / 1000
        const entry = cache.get(key)
        if (entry) {
          const age = now - entry.storedAt
          if (age < entry.ttl) return send(res, req, entry.status, entry.headers, entry.body, 'HIT', Math.floor(age), decision.matched)
          // Expired: serve the old copy once while a new one is fetched (stale-while-revalidate).
          if (!entry.refreshing && /stale-while-revalidate/i.test(String(entry.headers['cache-control'] ?? ''))) {
            entry.refreshing = true
            const refetch = fetchOrigin({ ...req, method: 'GET', headers: req.headers, url: req.url } as IncomingMessage, Buffer.alloc(0))
            refetch
              .then((fresh) => {
                if (storableHere(path, decision.armor, fresh.status, fresh.headers)) cache.set(key, { status: fresh.status, headers: fresh.headers, body: fresh.body, storedAt: Date.now() / 1000, ttl: lifetimeOf(fresh.headers) })
                else cache.delete(key)
              })
              .catch(() => {
                entry.refreshing = false
              })
            return send(res, req, entry.status, entry.headers, entry.body, 'UPDATING', Math.floor(age), decision.matched)
          }
          if (entry.refreshing) return send(res, req, entry.status, entry.headers, entry.body, 'STALE', Math.floor(age), decision.matched)
          cache.delete(key)
        }

        // A miss. Requests for the same missing address at the same moment share one trip to the origin.
        let pending = inflight.get(key)
        const leader = !pending
        if (!pending) {
          pending = fetchOrigin({ ...req, method: 'GET', headers: req.headers, url: req.url } as IncomingMessage, Buffer.alloc(0))
          inflight.set(key, pending)
        }
        const origin = await pending
        if (leader) inflight.delete(key)
        if (storableHere(path, decision.armor, origin.status, origin.headers)) {
          if (leader) cache.set(key, { status: origin.status, headers: origin.headers, body: origin.body, storedAt: Date.now() / 1000, ttl: lifetimeOf(origin.headers) })
          return send(res, req, origin.status, origin.headers, origin.body, 'MISS', undefined, decision.matched)
        }
        return send(res, req, origin.status, origin.headers, origin.body, 'DYNAMIC', undefined, decision.matched)
      } catch (error) {
        res.writeHead(502, { 'content-type': 'text/plain', 'cf-cache-status': 'DYNAMIC' })
        res.end(`edge simulator: ${String(error)}`)
      }
    })
  })

  return new Promise((resolve) => {
    server.listen(options.port, '127.0.0.1', () =>
      resolve({
        server,
        stats,
        cache,
        close: () => new Promise((done) => (server.closeAllConnections(), server.close(() => done()))),
        purge: (prefix) => {
          let removed = 0
          for (const key of [...cache.keys()]) {
            if (!prefix || key.startsWith(`https://${host}${prefix}`)) {
              cache.delete(key)
              removed++
            }
          }
          return removed
        },
      }),
    )
  })
}

// Run on its own:  npx tsx scripts/cloudflare/edge-sim.mts --origin 8080 --port 4000 --stage 1
if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
  const stage = Number(arg('stage', '1')) as Stage
  const port = Number(arg('port', '4000'))
  const originPort = Number(arg('origin', '8080'))
  const { stats } = await startEdge({ origin: { host: '127.0.0.1', port: originPort }, port, stage })
  console.log(`edge simulator on http://127.0.0.1:${port}  (stage ${stage}, origin :${originPort}); Ctrl-C to stop`)
  setInterval(() => console.log(`requests ${stats.requests}, to origin ${stats.originRequests}`, stats.byStatus), 15000).unref()
}
