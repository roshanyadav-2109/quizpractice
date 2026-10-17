import { HOST } from './cache-rules'
import { createPurgeScheduler, type PurgeScheduler } from './purge-scheduler'
import { anyAffectsPublicPages } from './tags'

/**
 * Asks Cloudflare to clear its copies of this site's pages, from the app itself, the moment public content changes (a teacher saves a
 * solution or a video, staff edit a paper, a question, an announcement, the taxonomy, or a script imports papers).
 *
 * It does nothing unless CLOUDFLARE_PURGE_TOKEN is set (a token with only Zone > Cache Purge > Purge), so development and any
 * environment without it behave exactly as before. It never throws and never waits: saving always succeeds, the purge follows within
 * a moment (see purge-scheduler.ts for how bursts are gathered to stay inside Cloudflare's Free-plan limit).
 */
const DEFAULT_ZONE = '464088c30e7b7cea874026b38bb34106'

const settings = () => ({
  token: process.env.CLOUDFLARE_PURGE_TOKEN ?? '',
  zone: process.env.CLOUDFLARE_ZONE_ID || DEFAULT_ZONE,
  base: (process.env.CLOUDFLARE_API_BASE || 'https://api.cloudflare.com/client/v4').replace(/\/$/, ''),
})

async function post(body: unknown): Promise<boolean> {
  const { token, zone, base } = settings()
  try {
    const res = await fetch(`${base}/zones/${zone}/purge_cache`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    })
    const json = (await res.json().catch(() => ({}))) as { success?: boolean }
    return res.ok && json.success !== false
  } catch {
    return false
  }
}

/** Clears this host's copies: everything under it, or the whole zone if Cloudflare will not take a prefix. */
export async function sendPurge(reasons: readonly string[]): Promise<boolean> {
  const ok = (await post({ prefixes: [`${HOST}/`] })) || (await post({ purge_everything: true }))
  const what = reasons.slice(0, 4).join(', ') + (reasons.length > 4 ? ` and ${reasons.length - 4} more` : '')
  if (ok) console.info(`[edge-purge] cleared Cloudflare's copies (${what})`)
  else console.warn(`[edge-purge] FAILED to clear Cloudflare's copies (${what}); will try again`)
  return ok
}

declare global {
  var __qsPurgeScheduler: PurgeScheduler | undefined
}

function scheduler(): PurgeScheduler {
  // One per process, kept across hot reloads in development.
  globalThis.__qsPurgeScheduler ??= createPurgeScheduler({
    send: sendPurge,
    // Two copies of the app each keep their own count, so each leaves 20 s between purges: at worst 6 a minute between them, and the
    // Free plan's bucket of 25 absorbs a burst (a failed purge is simply tried again).
    minGapMs: Number(process.env.EDGE_PURGE_MIN_GAP_MS) || 20_000,
    retryMs: process.env.EDGE_PURGE_RETRY_MS?.split(',').map(Number).filter((n) => n > 0),
  })
  return globalThis.__qsPurgeScheduler
}

/** Call after public content has changed and the app's own caches have been refreshed. */
export function purgeEdge(reason: string): void {
  if (!settings().token) return
  scheduler().request(reason)
}

/** The same, for a list of cache tags: only those that public pages show cause a purge. */
export function purgeEdgeForTags(tags: readonly string[]): void {
  if (anyAffectsPublicPages(tags)) purgeEdge(tags.join(','))
}
