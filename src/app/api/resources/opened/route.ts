import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * A study resource was opened or its PDF downloaded from the practice screen's Resources rail
 * (supabase/migrations/0080_resource_opens.sql): { id, action: 'open' | 'download', path }.
 *
 * Who is signed in is read from the session here, never from the request. Anything malformed, or sent from another
 * site, is dropped without a word: the answer is always 204, so the browser has nothing to retry and a probe learns
 * nothing.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const done = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })

/** Sent from one of the site's own pages: the Origin (when the browser sends one) is this host. */
function sameSite(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return true
  try {
    return new URL(origin).host === new URL(request.url).host || new URL(origin).host === request.headers.get('host')
  } catch {
    return false
  }
}

export async function POST(request: Request) {
  if (!sameSite(request)) return done()
  const text = await request.text().catch(() => '')
  if (text.length > 1000) return done()
  let body: Record<string, unknown>
  try {
    body = JSON.parse(text) as Record<string, unknown>
  } catch {
    return done()
  }

  const id = typeof body.id === 'string' && UUID.test(body.id) ? body.id : null
  const action = body.action === 'open' || body.action === 'download' ? body.action : null
  const raw = typeof body.path === 'string' ? body.path.split(/[?#]/)[0] : ''
  const path = raw.startsWith('/') && raw.length <= 300 ? raw : null
  if (!id || !action) return done()

  const profile = await getCurrentProfile().catch(() => null)
  const admin = createAdminClient()
  const row = { resource_id: id, user_id: profile?.id ?? null, action, path }
  let { error } = await admin.from('resource_opens').insert(row)
  // An account that is not (or no longer) on record: the open still counts, without it.
  if (error?.code === '23503' && row.user_id) ({ error } = await admin.from('resource_opens').insert({ ...row, user_id: null }))
  // 23503 again: the resource itself was removed. Nothing to note.
  if (error && error.code !== '23503') console.error(`resource open not recorded — ${error.message}`)
  return done()
}
