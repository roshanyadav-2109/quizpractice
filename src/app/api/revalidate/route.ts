import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { refresh, refreshHere } from '@/lib/cache'
import { bumpContentVersion } from '@/lib/content-version'
import { anyAffectsPublicPages } from '@/lib/edge/tags'

const input = z.object({
  tags: z
    .array(z.string().regex(/^(taxonomy|catalogue|spotlight|solutions|search|activity|(set|user):[0-9a-f-]{36})$/, 'Unknown tag.'))
    .min(1)
    .max(50),
  /** Set by another copy of the app relaying a change it has already handled: expire here and stop (no purge, no relay). */
  peer: z.boolean().optional(),
})

/** Whether the request carries the revalidation secret, compared in constant time. */
function authorised(request: Request): boolean {
  const secret = process.env.REVALIDATE_SECRET
  const given = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  if (!secret || given.length !== secret.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret))
}

/**
 * Clears cached content after a script has changed the database directly —
 * an import, a batch of transcriptions — which the site cannot see for
 * itself. `npm run cache:refresh` calls it. Staff edits in the admin clear
 * their own caches and do not need this.
 */
export async function POST(request: Request) {
  if (!authorised(request)) return Response.json({ error: 'Not allowed.' }, { status: 401 })
  const parsed = input.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 400 })
  if (parsed.data.peer) {
    // The "content changed" signal is a file on each machine: a change relayed from the other machine has to be signalled here too,
    // or the copies here would answer from their memory for up to a minute (content-version.ts).
    if (anyAffectsPublicPages(parsed.data.tags)) bumpContentVersion()
    refreshHere(...parsed.data.tags)
  } else refresh(...parsed.data.tags)
  return Response.json({ refreshed: parsed.data.tags })
}
