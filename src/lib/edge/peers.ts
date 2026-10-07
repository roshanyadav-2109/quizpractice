/**
 * The two copies of the app (ports 3100 and 3101) each keep their own page cache, and Next.js expires a cache only in the copy that was
 * told ("revalidation events are local by default": node_modules/next/dist/docs/01-app/02-guides/how-revalidation-works.md). So when
 * one copy handles a change, it tells the others over the local network, through the same secret-protected /api/revalidate route
 * that scripts use, and waits for them before Cloudflare is purged: a purge that came first would let Cloudflare fetch the old page
 * from the copy that had not heard, and keep it.
 *
 * Set APP_PEER_URLS to the copies' local addresses, e.g. http://127.0.0.1:3100,http://127.0.0.1:3101 (listing itself is harmless), in the
 * environment file both read. REVALIDATE_SECRET must be set too. Without them it does nothing, as before.
 */
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

/** The peers' base addresses. Only addresses on this machine are accepted, so a typo can never send the secret elsewhere. */
export function parsePeerUrls(value: string | undefined): string[] {
  const out: string[] = []
  for (const part of (value ?? '').split(',')) {
    const text = part.trim()
    if (!text) continue
    try {
      const url = new URL(text)
      if ((url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK.has(url.hostname)) out.push(url.origin)
    } catch {
      // Not an address: ignored.
    }
  }
  return [...new Set(out)]
}

export interface PeerOptions {
  peers?: string[]
  secret?: string
  /** For tests. */
  fetcher?: typeof fetch
  timeoutMs?: number
}

/** Tells the other copies to expire these tags too. Resolves when each has answered or the time is up; never throws. */
export async function notifyPeers(tags: readonly string[], options: PeerOptions = {}): Promise<{ told: number; failed: number }> {
  const peers = options.peers ?? parsePeerUrls(process.env.APP_PEER_URLS)
  const secret = options.secret ?? process.env.REVALIDATE_SECRET
  if (peers.length === 0 || !secret || tags.length === 0) return { told: 0, failed: 0 }
  const fetcher = options.fetcher ?? fetch
  const results = await Promise.allSettled(
    peers.map(async (peer) => {
      const res = await fetcher(`${peer}/api/revalidate`, {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
        // `peer` marks a relay: the copy that receives it expires its own caches and does nothing more (no purge, no further relay).
        body: JSON.stringify({ tags, peer: true }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 1_500),
      })
      if (!res.ok) throw new Error(String(res.status))
    }),
  )
  const failed = results.filter((r) => r.status === 'rejected').length
  if (failed > 0) console.warn(`[peers] ${failed} of ${peers.length} app copies could not be told about ${tags.join(',')}`)
  return { told: results.length - failed, failed }
}
