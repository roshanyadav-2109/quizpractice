import 'server-only'
import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { decideClaim, decideSource, madeNow, type Arrival, type ClaimAnswer } from './decide'
import { SOURCE_COOKIE, SOURCE_DAYS, decodeTouch } from './touch'

/**
 * The server's half of "where did this account come from" (src/lib/source/touch.ts has the browser's half): it writes a
 * new account's row in signup_sources (migration 0072), by the rules in src/lib/source/decide.ts, from either of:
 *
 *  - recordSignupSource, at the sign-in step on the server (/auth/callback: email links);
 *  - claimSignupSource, when a signed-in browser hands its record over (/api/signup-source), which is how Google's
 *    sign-in button, signing in within the page, gets its source.
 *
 * Once: a second sign-in, or a second tab, finds the row there and changes nothing.
 *
 * A row that cannot be written is logged and the sign-in goes on. After a row is written from the browser's record,
 * the record is spent (the caller clears it): the next account made in this browser (a shared computer) starts from its
 * own visits.
 */

const DEVICE = /^[0-9a-f-]{36}$/i

/** Writes a new account's source; true when the browser's record was used. */
export async function recordSignupSource(user: { id: string; created_at?: string | null }): Promise<boolean> {
  try {
    const now = Date.now()
    if (!madeNow(user.created_at, now)) return false

    const { touch, arrival } = await evidence(now, true)
    const row = decideSource({ userId: user.id, createdAt: user.created_at, now, touch, arrival })
    if (!row) return false
    const { error } = await createAdminClient().from('signup_sources').upsert(row, { onConflict: 'user_id', ignoreDuplicates: true })
    if (error) {
      console.error(`signup source not recorded — ${error.message}`)
      return false
    }
    return touch !== null
  } catch (error) {
    console.error(`signup source not recorded — ${String(error).slice(0, 200)}`)
    return false
  }
}

/** The browser's record, or a share arrival this browser made: what the server can know of where an account came from. */
async function evidence(now: number, withArrival: boolean) {
  const store = await cookies()
  const touch = decodeTouch(store.get(SOURCE_COOKIE)?.value)
  let arrival: Arrival | null = null
  const device = store.get('qs_did')?.value
  if (!touch && withArrival && device && DEVICE.test(device)) {
    const { data } = await createAdminClient()
      .from('share_events')
      .select('code, path, at')
      .eq('device_id', device)
      .eq('kind', 'arrive')
      .gte('at', new Date(now - SOURCE_DAYS * 86_400_000).toISOString())
      .order('at', { ascending: true })
      .limit(1)
    arrival = (data?.[0] as Arrival | undefined) ?? null
  }
  return { touch, arrival }
}

/**
 * A signed-in browser's record handed over (decideClaim): `clientNow` is the browser's clock as it sent it, to correct
 * the record's times by. Answers whether a row was kept, and whether the browser's record was used (then spent).
 */
export async function claimSignupSource(
  user: { id: string; created_at?: string | null },
  clientNow: number,
): Promise<{ answer: ClaimAnswer | 'exists' | 'error'; usedRecord: boolean }> {
  try {
    const now = Date.now()
    const admin = createAdminClient()
    const { data: held, error: readError } = await admin.from('signup_sources').select('user_id').eq('user_id', user.id).maybeSingle()
    if (readError) throw new Error(readError.message)
    if (held) return { answer: 'exists', usedRecord: false }

    const { touch, arrival } = await evidence(now, madeNow(user.created_at, now))
    const { answer, row } = decideClaim({ userId: user.id, createdAt: user.created_at, now, clientNow, touch, arrival })
    if (!row) return { answer, usedRecord: false }
    const { error } = await admin.from('signup_sources').upsert(row, { onConflict: 'user_id', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
    return { answer: 'saved', usedRecord: touch !== null }
  } catch (error) {
    console.error(`signup source not claimed — ${String(error).slice(0, 200)}`)
    return { answer: 'error', usedRecord: false }
  }
}
