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
