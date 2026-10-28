import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyReferrer, cleanLanding, cleanRef, creditFor, decodeTouch, encodeTouch, noteVisit, type Touch } from './touch'

const OWN = ['quizspacee.com', 'www.quizspacee.com', 'quizspace.unknowniitians.com']
const DAY = 86_400_000
const visit = (now: number, more: Partial<Parameters<typeof noteVisit>[1]> = {}) => ({
  now,
  path: '/',
  referrer: null,
  ref: null,
  share: null,
  ...more,
})

test('a tag is written as the owner wrote it, cleaned of anything but letters, digits, - and _', () => {
  assert.equal(cleanRef('whatsapp'), 'whatsapp')
  assert.equal(cleanRef('yt-maths1-video'), 'yt-maths1-video')
  assert.equal(cleanRef('Rahul_Group'), 'Rahul_Group')
  assert.equal(cleanRef('insta bio!'), 'instabio')
  assert.equal(cleanRef('📱whatsapp'), 'whatsapp')
  assert.equal(cleanRef('x'.repeat(80)), 'x'.repeat(50))
  assert.equal(cleanRef('!!!'), null)
  assert.equal(cleanRef(''), null)
  assert.equal(cleanRef(null), null)
})

test('referring sites are named; the site itself and none at all are "no referrer"', () => {
  const cases: [string | null, string][] = [
    ['https://www.google.com/', 'google'],
    ['https://www.google.co.in/', 'google'],
    ['https://mail.google.com/', 'gmail'],
    ['https://gemini.google.com/app', 'gemini'],
    ['https://m.youtube.com/watch?v=x', 'youtube'],
    ['https://youtu.be/x', 'youtube'],
    ['https://l.instagram.com/', 'instagram'],
    ['https://lm.facebook.com/', 'facebook'],
    ['https://web.whatsapp.com/', 'whatsapp'],
    ['https://t.me/somechannel', 'telegram'],
    ['https://t.co/abc', 'x'],
    ['https://www.bing.com/', 'bing'],
    ['https://chatgpt.com/', 'chatgpt'],
    ['https://www.unknowniitians.com/iitm-bs', 'unknowniitians.com'],
    ['https://www.iitmbsdegree.in/', 'iitmbsdegree.in'],
    ['https://ds.study.iitm.ac.in/', 'iitm.ac.in'],
    ['https://www.example.org/page', 'example.org'],
    ['android-app://com.google.android.gm/', 'gmail'],
    ['android-app://com.whatsapp/', 'whatsapp'],
    ['android-app://com.some.reader/', 'app:com.some.reader'],
    ['https://quizspacee.com/papers', 'no referrer'],
    ['https://quizspace.unknowniitians.com/', 'no referrer'],
    ['', 'no referrer'],
    [null, 'no referrer'],
    ['not a url', 'no referrer'],
  ]
  for (const [referrer, name] of cases) assert.equal(classifyReferrer(referrer, OWN), name, String(referrer))
})

test('the landing page is kept as a bare path', () => {
  assert.equal(cleanLanding('/pyq/maths-1?ref=x#top'), '/pyq/maths-1')
  assert.equal(cleanLanding('//evil.example'), '/')
  assert.equal(cleanLanding('https://x.y/'), '/')
})

test('the first visit sets the landing page and how it came; later visits do not change them', () => {
  const first = noteVisit(null, visit(1000, { path: '/pyq/maths-1', referrer: 'https://www.google.com/' }), OWN)
  assert.equal(first.changed, true)
  assert.deepEqual({ l: first.touch.l, a: first.touch.a, e: first.touch.e }, { l: '/pyq/maths-1', a: 'google', e: null })
  const later = noteVisit(first.touch, visit(1000 + DAY, { path: '/papers', referrer: 'https://www.bing.com/' }), OWN)
  assert.equal(later.changed, false)
  assert.deepEqual(later.touch, first.touch)
})

test('the first explicit source wins for 30 days, then a new one may take its place', () => {
  let { touch } = noteVisit(null, visit(0, { referrer: 'https://www.google.com/' }), OWN)
  touch = noteVisit(touch, visit(DAY, { ref: 'whatsapp' }), OWN).touch
  assert.deepEqual(touch.e, { k: 'ref', v: 'whatsapp', t: DAY })
  const share = noteVisit(touch, visit(2 * DAY, { share: 'K8f2Qa9xLm' }), OWN)
  assert.equal(share.changed, false)
  assert.deepEqual(share.touch.e, { k: 'ref', v: 'whatsapp', t: DAY })
  const yt = noteVisit(touch, visit(5 * DAY, { ref: 'yt' }), OWN)
  assert.equal(yt.touch.e?.v, 'whatsapp')
  // Past 30 days the whole record starts again, first visit and all.
  const fresh = noteVisit(touch, visit(31 * DAY + 1, { ref: 'yt', referrer: 'https://www.bing.com/', path: '/x' }), OWN)
  assert.deepEqual(
    { t: fresh.touch.t, l: fresh.touch.l, a: fresh.touch.a, e: fresh.touch.e },
    { t: 31 * DAY + 1, l: '/x', a: 'bing', e: { k: 'ref', v: 'yt', t: 31 * DAY + 1 } },
  )
})

test('an explicit source older than 30 days is forgotten even while the first visit is not', () => {
  let { touch } = noteVisit(null, visit(0, { ref: 'old' }), OWN)
  // The first visit is refreshed only by starting over; here the explicit one ages out on its own clock.
  touch = { ...touch, t: 10 * DAY }
  const next = noteVisit(touch, visit(31 * DAY, { share: 'K8f2Qa9xLm' }), OWN)
  assert.deepEqual(next.touch.e, { k: 'share', v: 'K8f2Qa9xLm', t: 31 * DAY })
})

test('a share code is taken only in its exact form; a tag beats a share in the same address', () => {
  assert.equal(noteVisit(null, visit(0, { share: 'short' }), OWN).touch.e, null)
  assert.deepEqual(noteVisit(null, visit(0, { share: 'K8f2Qa9xLm', ref: 'wa' }), OWN).touch.e, { k: 'ref', v: 'wa', t: 0 })
})

test('the cookie text holds the record exactly, and anything else reads as nothing', () => {
  const touch: Touch = { v: 1, t: 1761700000000, l: '/pyq/maths-1', a: 'google', e: { k: 'share', v: 'K8f2Qa9xLm', t: 1761700005000 } }
  const text = encodeTouch(touch)
  assert.match(text, /^[A-Za-z0-9_-]+$/)
  assert.deepEqual(decodeTouch(text), touch)
  assert.deepEqual(decodeTouch(encodeTouch({ ...touch, e: { k: 'ref', v: 'whatsapp', t: 5 } }))?.e, { k: 'ref', v: 'whatsapp', t: 5 })
  for (const bad of ['', 'not-base64!!', encodeTouch({ ...touch, v: 2 as 1 }), 'x'.repeat(3000), null, undefined]) {
    assert.equal(decodeTouch(bad as string), null)
  }
  // A forged tag is cleaned the same way as one in a link.
  assert.equal(decodeTouch(encodeTouch({ ...touch, e: { k: 'ref', v: 'a b<c>', t: 5 } }))?.e?.v, 'abc')
  assert.equal(decodeTouch(encodeTouch({ ...touch, e: { k: 'share', v: 'bad', t: 5 } })), null)
})

test('a new account is credited with the explicit source, else with how the first visit came', () => {
  const base: Touch = { v: 1, t: 100, l: '/x', a: 'google', e: null }
  assert.deepEqual(creditFor(base), { kind: 'auto', value: 'google', landing: '/x', firstVisit: 100, touched: 100 })
  assert.deepEqual(creditFor({ ...base, e: { k: 'ref', v: 'whatsapp', t: 200 } }), {
    kind: 'ref',
    value: 'whatsapp',
    landing: '/x',
    firstVisit: 100,
    touched: 200,
  })
})
