/**
 * The two copies of the app (ports 3100 and 3101) each keep their own page cache, and Next.js expires a cache only in the copy that was
 * told ("revalidation events are local by default": node_modules/next/dist/docs/01-app/02-guides/how-revalidation-works.md). So when
 * one copy handles a change, it tells the others over the local network, through the same secret-protected /api/revalidate route
 * that scripts use, and waits for them before Cloudflare is purged: a purge that came first would let Cloudflare fetch the old page
 * from the copy that had not heard, and keep it.
 *
 * Set APP_PEER_URLS to the copies' local addresses, e.g. http://127.0.0.1:3100,http://127.0.0.1:3101 (listing itself is harmless), in the
 * environment file both read. REVALIDATE_SECRET must be set too. Without them it does nothing, as before.
 *
 * The copies on the second machine (Oracle, docs/oracle-expansion.md) are reached through the encrypted tunnel between the machines, on
 * its private addresses 10.66.0.x. A copy that could not be told (restarting, or the tunnel down for a moment) is told again every few
 * seconds until it answers: by then it may be taking visitors again, and must not go on serving what changed.
 */
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
/** The tunnel between the two machines (deploy/vps/oracle/README.md): nothing else uses these addresses. */
const TUNNEL = /^10\.66\.0\.\d{1,3}$/

/** The peers' base addresses. Only this machine and the tunnel are accepted, so a typo can never send the secret elsewhere. */
export function parsePeerUrls(value: string | undefined): string[] {
  const out: string[] = []
  for (const part of (value ?? '').split(',')) {
    const text = part.trim()
    if (!text) continue
    try {
      const url = new URL(text)
      if ((url.protocol === 'http:' || url.protocol === 'https:') && (LOOPBACK.has(url.hostname) || TUNNEL.test(url.hostname))) {
        out.push(url.origin)
      }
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
  /** How long to wait before telling a copy that did not answer again; 0 never tries again. */
  retryMs?: number
}

const RETRY_MS = 10_000
/** A copy unreachable for this long has been restarted since (its memory is fresh) or is out of rotation for good: stop. */
const GIVE_UP_MS = 2 * 60 * 60_000

/** What each copy that did not answer has still to be told, and since when. */
const owed = new Map<string, { tags: Set<string>; since: number; waiting: boolean }>()

/** Keeps the tags for a copy that did not answer and tells it again later, all it missed at once, until it answers or it is time to stop. */
function owe(peer: string, tags: readonly string[], send: (tags: readonly string[]) => Promise<void>, retryMs: number): void {
  let entry = owed.get(peer)
  if (!entry) {
    entry = { tags: new Set(), since: Date.now(), waiting: false }
    owed.set(peer, entry)
  }
  for (const tag of tags) entry.tags.add(tag)
  if (entry.waiting) return
  const current = entry
  const later = () => {
    current.waiting = true
    const timer = setTimeout(() => {
      const due = [...current.tags]
      send(due).then(
        () => {
          for (const tag of due) current.tags.delete(tag)
          current.waiting = false
          if (current.tags.size === 0) owed.delete(peer)
          else later()
        },
        () => {
          if (Date.now() - current.since > GIVE_UP_MS) {
            owed.delete(peer)
            console.warn(`[peers] gave up telling ${peer} about ${due.join(',')}`)
          } else later()
        },
      )
    }, retryMs)
    // Never keeps the process alive on its own.
    timer.unref?.()
  }
  later()
}

/** Tells the other copies to expire these tags too. Resolves when each has answered or the time is up; never throws. */
export async function notifyPeers(tags: readonly string[], options: PeerOptions = {}): Promise<{ told: number; failed: number }> {
  const peers = options.peers ?? parsePeerUrls(process.env.APP_PEER_URLS)
  const secret = options.secret ?? process.env.REVALIDATE_SECRET
  if (peers.length === 0 || !secret || tags.length === 0) return { told: 0, failed: 0 }
  const fetcher = options.fetcher ?? fetch
  const retryMs = options.retryMs ?? RETRY_MS
  const tell = (peer: string, list: readonly string[]) =>
    fetcher(`${peer}/api/revalidate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      // `peer` marks a relay: the copy that receives it expires its own caches and does nothing more (no purge, no further relay).
      body: JSON.stringify({ tags: list, peer: true }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 1_500),
    }).then((res) => {
      if (!res.ok) throw new Error(String(res.status))
    })
  const results = await Promise.allSettled(peers.map((peer) => tell(peer, tags)))
  const missed = peers.filter((_peer, index) => results[index].status === 'rejected')
  if (missed.length > 0) {
    console.warn(`[peers] ${missed.length} of ${peers.length} app copies could not be told about ${tags.join(',')}`)
    if (retryMs > 0) for (const peer of missed) owe(peer, tags, (list) => tell(peer, list), retryMs)
  }
  return { told: results.length - missed.length, failed: missed.length }
}
