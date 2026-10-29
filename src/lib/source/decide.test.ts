import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TRACKING_FROM, decideClaim, decideSource } from './decide'
import type { Touch } from './touch'

const NOW = Date.parse('2026-10-29T10:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
const touch: Touch = { v: 1, t: NOW - 3 * 86_400_000, l: '/pyq/maths-1', a: 'google', e: null }

test('only an account made in this sign-in is credited', () => {
  const base = { userId: 'u1', now: NOW, touch, arrival: null }
  assert.notEqual(decideSource({ ...base, createdAt: iso(NOW - 5_000) }), null)
  assert.notEqual(decideSource({ ...base, createdAt: iso(NOW - 9 * 60_000) }), null)
  assert.equal(decideSource({ ...base, createdAt: iso(NOW - 11 * 60_000) }), null)
  assert.equal(decideSource({ ...base, createdAt: iso(NOW - 40 * 86_400_000) }), null)
  assert.equal(decideSource({ ...base, createdAt: iso(NOW + 11 * 60_000) }), null)
  assert.equal(decideSource({ ...base, createdAt: null }), null)
  assert.equal(decideSource({ ...base, createdAt: 'not a date' }), null)
})

test('the browser record gives the source: explicit first, else how the first visit came', () => {
  const created = iso(NOW - 2_000)
  assert.deepEqual(decideSource({ userId: 'u1', createdAt: created, now: NOW, touch, arrival: null }), {
    user_id: 'u1',
    kind: 'auto',
    value: 'google',
    landing: '/pyq/maths-1',
    first_visit_at: iso(touch.t),
    touched_at: iso(touch.t),
  })
  const tagged: Touch = { ...touch, e: { k: 'ref', v: 'whatsapp', t: NOW - 86_400_000 } }
  assert.deepEqual(decideSource({ userId: 'u1', createdAt: created, now: NOW, touch: tagged, arrival: null }), {
    user_id: 'u1',
    kind: 'ref',
    value: 'whatsapp',
    landing: '/pyq/maths-1',
    first_visit_at: iso(touch.t),
    touched_at: iso(NOW - 86_400_000),
  })
})

test('the browser record beats a share arrival; without it, an arrival in 30 days counts, else none', () => {
  const created = iso(NOW - 2_000)
  const arrival = { code: 'K8f2Qa9xLm', path: '/paper/x', at: iso(NOW - 2 * 86_400_000) }
  assert.equal(decideSource({ userId: 'u1', createdAt: created, now: NOW, touch, arrival })?.kind, 'auto')
  assert.deepEqual(decideSource({ userId: 'u1', createdAt: created, now: NOW, touch: null, arrival }), {
    user_id: 'u1',
    kind: 'share',
    value: 'K8f2Qa9xLm',
    landing: '/paper/x',
    first_visit_at: arrival.at,
    touched_at: arrival.at,
  })
  const stale = { ...arrival, at: iso(NOW - 31 * 86_400_000) }
  assert.equal(decideSource({ userId: 'u1', createdAt: created, now: NOW, touch: null, arrival: stale })?.kind, 'none')
  assert.deepEqual(decideSource({ userId: 'u1', createdAt: created, now: NOW, touch: null, arrival: null }), {
    user_id: 'u1',
    kind: 'none',
    value: null,
    landing: null,
    first_visit_at: null,
    touched_at: null,
  })
})

test('a record handed over after sign-in is kept only if its first visit came before the account', () => {
  const made = Date.parse('2026-10-29T06:18:54Z')
  const visit: Touch = { v: 1, t: made - 3 * 60_000, l: '/pyq', a: 'google', e: { k: 'ref', v: 'whatsapp', t: made - 60_000 } }
  // Handed over hours later, from a browser whose clock agrees with the server's.
  const later = Date.parse('2026-10-29T13:00:00Z')
  assert.deepEqual(decideClaim({ userId: 'u1', createdAt: iso(made), now: later, clientNow: later, touch: visit, arrival: null }), {
    answer: 'saved',
    row: {
      user_id: 'u1',
      kind: 'ref',
      value: 'whatsapp',
      landing: '/pyq',
      first_visit_at: iso(made - 3 * 60_000),
      touched_at: iso(made - 60_000),
    },
  })
  // This browser first saw the site after the account was made (it was made elsewhere): nothing is kept.
  const afterwards: Touch = { ...visit, t: made + 2 * 3_600_000, e: null }
  assert.deepEqual(decideClaim({ userId: 'u1', createdAt: iso(made), now: later, clientNow: later, touch: afterwards, arrival: null }), {
    answer: 'after_signup',
    row: null,
  })
  // A tag picked up after the account was made does not count; the first visit's own source does.
  const lateTag: Touch = { ...visit, e: { k: 'ref', v: 'yt', t: made + 3_600_000 } }
  assert.equal(decideClaim({ userId: 'u1', createdAt: iso(made), now: later, clientNow: later, touch: lateTag, arrival: null }).row?.value, 'google')
})

test('the browser clock is corrected by how far it is from the server', () => {
  const made = Date.parse('2026-10-29T10:00:00Z')
  const now = Date.parse('2026-10-29T10:01:00Z')
  // The browser runs 2 hours slow: its first visit, 5 minutes before the account, reads 07:55 on its own clock.
  const slow = 2 * 3_600_000
  const visit: Touch = { v: 1, t: made - 5 * 60_000 - slow, l: '/', a: 'youtube', e: null }
  const result = decideClaim({ userId: 'u1', createdAt: iso(made), now, clientNow: now - slow, touch: visit, arrival: null })
  assert.equal(result.answer, 'saved')
  assert.equal(result.row?.first_visit_at, iso(made - 5 * 60_000))
  // Two hours fast, a visit made after the account still reads as after it.
  const fast = -2 * 3_600_000
  const lateVisit: Touch = { v: 1, t: made + 30 * 60_000 - fast, l: '/', a: 'youtube', e: null }
  assert.equal(decideClaim({ userId: 'u1', createdAt: iso(made), now, clientNow: now - fast, touch: lateVisit, arrival: null }).answer, 'after_signup')
  // A clock off by more than a week is not believed: no correction.
  const wild = decideClaim({ userId: 'u1', createdAt: iso(made), now, clientNow: now - 30 * 86_400_000, touch: { ...visit, t: made - 60_000 }, arrival: null })
  assert.equal(wild.row?.first_visit_at, iso(made - 60_000))
})

test('accounts from before tracking get nothing; with no record, only the sign-in itself counts', () => {
  const touch: Touch = { v: 1, t: TRACKING_FROM - 86_400_000, l: '/', a: 'google', e: null }
  assert.deepEqual(decideClaim({ userId: 'u1', createdAt: iso(TRACKING_FROM - 60_000), now: NOW, clientNow: NOW, touch, arrival: null }), {
    answer: 'before_tracking',
    row: null,
  })
  const made = iso(NOW - 2_000)
  assert.equal(decideClaim({ userId: 'u1', createdAt: made, now: NOW, clientNow: NOW, touch: null, arrival: null }).row?.kind, 'none')
  assert.deepEqual(decideClaim({ userId: 'u1', createdAt: iso(NOW - 3_600_000), now: NOW, clientNow: NOW, touch: null, arrival: null }), {
    answer: 'not_new',
    row: null,
  })
})
