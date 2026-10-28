import 'server-only'
import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { decideSource, madeNow, type Arrival } from './decide'
import { SOURCE_COOKIE, SOURCE_DAYS, decodeTouch } from './touch'

/**
 * The sign-in step's half of "where did this account come from" (src/lib/source/touch.ts has the browser's half):
 * called once a sign-in has a session, it writes a new account's row in signup_sources (migration 0072), by the rules
 * in src/lib/source/decide.ts. Once: a second sign-in, or a second tab, finds the row there and changes nothing.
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

    const store = await cookies()
    const touch = decodeTouch(store.get(SOURCE_COOKIE)?.value)
    const admin = createAdminClient()

    let arrival: Arrival | null = null
    const device = store.get('qs_did')?.value
    if (!touch && device && DEVICE.test(device)) {
      const { data } = await admin
        .from('share_events')
        .select('code, path, at')
        .eq('device_id', device)
        .eq('kind', 'arrive')
        .gte('at', new Date(now - SOURCE_DAYS * 86_400_000).toISOString())
        .order('at', { ascending: true })
        .limit(1)
      arrival = (data?.[0] as Arrival | undefined) ?? null
    }

    const row = decideSource({ userId: user.id, createdAt: user.created_at, now, touch, arrival })
    if (!row) return false
    const { error } = await admin.from('signup_sources').upsert(row, { onConflict: 'user_id', ignoreDuplicates: true })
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
