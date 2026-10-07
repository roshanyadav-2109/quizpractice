/**
 * The little Cloudflare API client and settings the other scripts share. Tokens come from the environment or the git-ignored
 * .env.local, never from a file in git:
 *
 *   CLOUDFLARE_CACHE_TOKEN   needs: Zone > Cache Rules > Edit   (apply.mts; also: Account > Account Rulesets > Edit may be asked for)
 *   CLOUDFLARE_PURGE_TOKEN   needs: Zone > Cache Purge > Purge  (purge.mts, deploy.sh)
 *   CLOUDFLARE_ZONE_ID       optional; the zone of unknowniitians.com is the default below
 *   CLOUDFLARE_API_BASE      optional; only for tests against a fake API
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The zone of unknowniitians.com (an identifier, not a secret). */
const DEFAULT_ZONE = '3eb55ad2f6e9fecf61485bc5e84d48b1'

function dotenv(): Record<string, string> {
  const file = fileURLToPath(new URL('../../.env.local', import.meta.url))
  if (!existsSync(file)) return {}
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => /^[A-Z_]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()]),
  )
}

const env = { ...dotenv(), ...Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined)) } as Record<string, string>

export const settings = {
  zone: env.CLOUDFLARE_ZONE_ID || DEFAULT_ZONE,
  base: (env.CLOUDFLARE_API_BASE || 'https://api.cloudflare.com/client/v4').replace(/\/$/, ''),
  cacheToken: env.CLOUDFLARE_CACHE_TOKEN || env.CLOUDFLARE_API_TOKEN || '',
  purgeToken: env.CLOUDFLARE_PURGE_TOKEN || env.CLOUDFLARE_API_TOKEN || '',
  /** Where the preflight looks: the live site, unless a test points it at a local chain. */
  liveBase: (env.EDGE_LIVE_BASE || 'https://quizspace.unknowniitians.com').replace(/\/$/, ''),
}

export interface ApiReply<T = unknown> {
  status: number
  ok: boolean
  result: T | null
  errors: Array<{ code?: number; message?: string }>
}

export async function cloudflare<T = unknown>(method: string, path: string, token: string, body?: unknown): Promise<ApiReply<T>> {
  const res = await fetch(`${settings.base}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; result?: T; errors?: ApiReply['errors'] }
  return { status: res.status, ok: res.ok && json.success !== false, result: json.result ?? null, errors: json.errors ?? [] }
}

export const describeErrors = (reply: ApiReply) => reply.errors.map((e) => `${e.code ?? ''} ${e.message ?? ''}`.trim()).join('; ') || `HTTP ${reply.status}`

/** A read-only look at the live site as an ordinary visitor (a browser-like agent: Cloudflare turns away the default curl one). */
export async function live(path: string, headers: Record<string, string> = {}): Promise<{ status: number; cacheControl: string; location: string }> {
  const res = await fetch(`${settings.liveBase}${path}`, {
    redirect: 'manual',
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; quizspace-edge-preflight)', ...headers },
  })
  await res.arrayBuffer()
  return { status: res.status, cacheControl: res.headers.get('cache-control') ?? '', location: res.headers.get('location') ?? '' }
}
