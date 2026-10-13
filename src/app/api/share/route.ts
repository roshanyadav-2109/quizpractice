import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { SHARE_CHANNELS, SHARE_CODE, SHARE_EVENT_KINDS, cleanPath, type ShareChannel, type ShareEventKind } from '@/lib/share/code'

/**
 * Share tracking (supabase/migrations/0058_share_tracking.sql), written by the browser's ShareBar and ShareTracker.
 *
 *   { type: 'link',  code, path, channel, device }   a share button was pressed: this code is that share
 *   { type: 'event', code, kind, path, device }      someone arrived through a shared link, opened a page, or signed in
 *
 * Who is signed in is read from the session here, never from the request. Anything malformed, or sent from another
 * site, is dropped without a word: the answer is always 204, so the browser has nothing to retry and a probe learns
 * nothing.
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
  if (!sameSite(request)) return done()
  const text = await request.text().catch(() => '')
  if (text.length > 2000) return done()
  let body: Record<string, unknown>
  try {
    body = JSON.parse(text) as Record<string, unknown>
  } catch {
    return done()
  }

  const code = typeof body.code === 'string' && SHARE_CODE.test(body.code) ? body.code : null
  const path = typeof body.path === 'string' ? cleanPath(body.path) : null
  const device = typeof body.device === 'string' && DEVICE.test(body.device) ? body.device : null
  if (!code || !path) return done()

  const profile = await getCurrentProfile().catch(() => null)
  const admin = createAdminClient()

  if (body.type === 'link') {
    const channel = SHARE_CHANNELS.includes(body.channel as ShareChannel) ? (body.channel as ShareChannel) : null
    if (!channel) return done()
    const row = { code, path, channel, sharer_id: profile?.id ?? null, sharer_device: device }
    let { error } = await admin.from('share_links').upsert(row, { onConflict: 'code', ignoreDuplicates: true })
    // An account that is not (or no longer) on record: the share still counts, as the browser's.
    if (error?.code === '23503') {
      ;({ error } = await admin.from('share_links').upsert({ ...row, sharer_id: null }, { onConflict: 'code', ignoreDuplicates: true }))
    }
    if (error) console.error(`share link not recorded — ${error.message}`)
    return done()
  }

  if (body.type === 'event') {
    const kind = SHARE_EVENT_KINDS.includes(body.kind as ShareEventKind) ? (body.kind as ShareEventKind) : null
    if (!kind) return done()
    // A sign-in is only worth recording for someone who is signed in.
    if (kind === 'signin' && !profile) return done()
    const row = { code, kind, path, device_id: device, user_id: profile?.id ?? null }
    let { error } = await admin.from('share_events').insert(row)
    // An account that is not (or no longer) on record: the visit still counts, as the browser's.
    const accountKnown = error?.code !== '23503'
    if (!accountKnown) ({ error } = await admin.from('share_events').insert({ ...row, user_id: null }))
    if (error) console.error(`share event not recorded — ${error.message}`)

    // Signed in now: what this browser did before signing in is theirs too.
    if (profile && device && accountKnown) {
      const { error: claimError } = await admin
        .from('share_events')
        .update({ user_id: profile.id })
        .eq('device_id', device)
        .is('user_id', null)
      if (claimError) console.error(`share events not claimed — ${claimError.message}`)
    }
  }
  return done()
}
