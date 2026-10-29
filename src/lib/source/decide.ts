import { SOURCE_DAYS, creditFor, type Touch } from './touch'

/**
 * The decision behind a new account's row in signup_sources (src/lib/source/record.ts does the reading and writing):
 *
 *  - Only an account made in this sign-in is credited: one made more than 10 minutes before (or after) now was made
 *    elsewhere, and never takes what this browser saw.
 *  - From the browser's record (src/lib/source/touch.ts); failing that, from a shared link this browser arrived through
 *    in the last 30 days (share tracking keeps those by browser); failing that, "none".
 */

export const NEW_FOR_MS = 10 * 60_000
/** When Quiz Space started keeping where new accounts came from: an account made before it has no source. */
export const TRACKING_FROM = Date.parse('2026-10-28T20:20:00Z')
/** A browser clock further off than this is not believed, and no correction is made for it. */
const MAX_SKEW_MS = 7 * 86_400_000

export interface SourceRow {
  user_id: string
  kind: 'ref' | 'share' | 'auto' | 'none'
  value: string | null
  landing: string | null
  first_visit_at: string | null
  touched_at: string | null
}

/** A share arrival this browser made, from share tracking. */
export interface Arrival {
  code: string
  path: string | null
  at: string
}

/** Whether an account made at `createdAt` was made in the sign-in happening `now`. */
export function madeNow(createdAt: string | null | undefined, now: number): boolean {
  const made = Date.parse(createdAt ?? '')
  return Number.isFinite(made) && Math.abs(now - made) <= NEW_FOR_MS
}

/** The row for a new account, or null when the account is not new. */
export function decideSource(input: {
  userId: string
  createdAt: string | null | undefined
  now: number
  touch: Touch | null
  arrival: Arrival | null
}): SourceRow | null {
  if (!madeNow(input.createdAt, input.now)) return null
  if (input.touch) {
    const credit = creditFor(input.touch)
    return {
      user_id: input.userId,
      kind: credit.kind,
      value: credit.value,
      landing: credit.landing,
      first_visit_at: new Date(credit.firstVisit).toISOString(),
      touched_at: new Date(credit.touched).toISOString(),
    }
  }
  const arrived = input.arrival ? Date.parse(input.arrival.at) : NaN
  if (input.arrival && Number.isFinite(arrived) && input.now - arrived <= SOURCE_DAYS * 86_400_000) {
    return {
      user_id: input.userId,
      kind: 'share',
      value: input.arrival.code,
      landing: input.arrival.path,
      first_visit_at: input.arrival.at,
      touched_at: input.arrival.at,
    }
  }
  return { user_id: input.userId, kind: 'none', value: null, landing: null, first_visit_at: null, touched_at: null }
}

export type ClaimAnswer = 'saved' | 'after_signup' | 'before_tracking' | 'not_new'

/**
 * The decision when a signed-in browser hands over its record (POST /api/signup-source), which it does once per account,
 * at any time after signing in: Google's sign-in button signs in within the page, so there is no sign-in step on the
 * server to read the record then.
 *
 *  - Only for an account made since tracking began.
 *  - The record's times are the browser's clock: each is moved by how far that clock is from the server's (the browser
 *    sends its own "now" with the record), so they compare with the account's own time.
 *  - Kept only if this browser's first visit came before the account was made (10 minutes either way): a browser that
 *    first saw the site after the account existed did not bring it. Its explicit source counts on the same condition.
 *  - With no record at all: a share arrival or "none", as at sign-in (decideSource), but only in the sign-in's own
 *    10 minutes; later, nothing is known and nothing is kept.
 */
export function decideClaim(input: {
  userId: string
  createdAt: string | null | undefined
  now: number
  clientNow: number
  touch: Touch | null
  arrival: Arrival | null
}): { answer: ClaimAnswer; row: SourceRow | null } {
  const made = Date.parse(input.createdAt ?? '')
  if (!Number.isFinite(made) || made < TRACKING_FROM) return { answer: 'before_tracking', row: null }
  if (!input.touch) {
    const row = decideSource({ ...input, touch: null })
    return row ? { answer: 'saved', row } : { answer: 'not_new', row: null }
  }
  const skew = Number.isFinite(input.clientNow) && Math.abs(input.now - input.clientNow) <= MAX_SKEW_MS ? input.now - input.clientNow : 0
  const first = input.touch.t + skew
  if (first > made + NEW_FOR_MS) return { answer: 'after_signup', row: null }
  const explicit = input.touch.e && input.touch.e.t + skew <= made + NEW_FOR_MS ? input.touch.e : null
  const touched = explicit ? explicit.t + skew : first
  return {
    answer: 'saved',
    row: {
      user_id: input.userId,
      kind: explicit ? explicit.k : 'auto',
      value: explicit ? explicit.v : input.touch.a,
      landing: input.touch.l,
      first_visit_at: new Date(first).toISOString(),
      touched_at: new Date(touched).toISOString(),
    },
  }
}
