import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decideSource } from './decide'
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
