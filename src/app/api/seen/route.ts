import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { readSponsorEvents, screenOf } from '@/lib/sponsor/event'

/**
 * What happened to an advertiser's ad (supabase/migrations/0087_sponsor_events.sql), sent by src/lib/sponsor/track.ts:
 *
 *   { device, events: [{ kind, sponsor, place, path, visit?, away?, ago? }] }
 *
 * Who is signed in is read from the session here, never from the request. Anything malformed, sent from another site or
 * by a program is dropped without a word: the answer is always 204. Only the live site records.
 */

const DEVICE = /^[0-9a-f-]{36}$/i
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
  if (process.env.NODE_ENV !== 'production' || !sameSite(request)) return done()
  const screen = screenOf(request.headers.get('user-agent'))
  const text = await request.text().catch(() => '')
  if (!screen || text.length > 8000) return done()
  let body: { device?: unknown }
  try {
    body = JSON.parse(text) as { device?: unknown }
  } catch {
    return done()
  }
  const events = readSponsorEvents(body, Date.now())
  if (events.length === 0) return done()

  const device = typeof body.device === 'string' && DEVICE.test(body.device) ? body.device : null
  const profile = await getCurrentProfile().catch(() => null)
  const admin = createAdminClient()

  const rows = events.map((event) => ({ ...event, screen, device_id: device, user_id: profile?.id ?? null }))
  let { error } = await admin.from('sponsor_events').insert(rows)
  // An account that is not (or no longer) on record: it still counts, as the browser's.
  const accountKnown = error?.code !== '23503'
  if (!accountKnown) ({ error } = await admin.from('sponsor_events').insert(rows.map((row) => ({ ...row, user_id: null }))))
  if (error) console.error(`sponsor events not recorded — ${error.message}`)

  // Signed in now: what this browser did before signing in is theirs too.
  if (profile && device && accountKnown) {
    const { error: claimError } = await admin.from('sponsor_events').update({ user_id: profile.id }).eq('device_id', device).is('user_id', null)
    if (claimError) console.error(`sponsor events not claimed — ${claimError.message}`)
  }
  return done()
}
