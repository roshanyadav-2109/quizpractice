import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { claimSignupSource } from '@/lib/source/record'
import { SOURCE_COOKIE } from '@/lib/source/touch'

/**
 * A signed-in browser hands over its record of where its visitor came from (src/lib/source/touch.ts), once per account
 * (components/site/ShareTracker.tsx): Google's sign-in button signs in within the page, so this is where a new account
 * made with it gets its source (src/lib/source/record.ts, claimSignupSource).
 *
 *   POST { now }  →  { answer: 'saved' | 'exists' | 'after_signup' | 'before_tracking' | 'not_new' | 'error' }
 *
 * The record itself comes from the browser's cookie, never from the request body; `now` is only the browser's clock, to
 * correct the record's times by. The account is read from the session and checked with Supabase Auth. Signed out, the
 * answer is "signed_out" and nothing happens.
 */
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { now?: unknown } | null
  const clientNow = typeof body?.now === 'number' && Number.isFinite(body.now) ? body.now : Number.NaN

  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user) return Response.json({ answer: 'signed_out' }, { headers: NO_STORE })

  const { answer, usedRecord } = await claimSignupSource(data.user, clientNow)
  // Kept from this browser's record: it is spent, so the next account made in this browser starts from its own visits.
  if (usedRecord) (await cookies()).set(SOURCE_COOKIE, '', { path: '/', maxAge: 0, sameSite: 'lax', secure: true })
  return Response.json({ answer }, { headers: NO_STORE })
}
