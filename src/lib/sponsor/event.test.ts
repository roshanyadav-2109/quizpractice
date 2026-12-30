import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SPONSOR_PLACES, allSponsors, sponsorsFor } from '@/lib/sponsors'
import { readSponsorEvents, screenOf } from './event'
import { duration, percent } from './words'

const NOW = Date.parse('2026-12-31T06:00:00Z')
const VISIT = '7d9f3a52-1111-4222-8333-444455556666'
const SPONSOR = allSponsors()[0].id
const event = (more: object) => ({ kind: 'view', sponsor: SPONSOR, place: 'home-top', path: '/', ...more })

test('a view, a click and the return from it are read, each at its own time', () => {
  const rows = readSponsorEvents(
    { events: [event({ ago: 2000 }), event({ kind: 'click', visit: VISIT }), event({ kind: 'return', visit: VISIT, away: 94.6 })] },
    NOW,
  )
  assert.deepEqual(rows.map((row) => [row.kind, row.visit, row.away_s, row.at]), [
    ['view', null, null, '2026-12-31T05:59:58.000Z'],
    ['click', VISIT, null, '2026-12-31T06:00:00.000Z'],
    ['return', VISIT, 95, '2026-12-31T06:00:00.000Z'],
  ])
})

test('anything that is not what it should be is left out', () => {
  const bad = [
    event({ kind: 'buy' }), event({ place: 'popup' }), event({ sponsor: 'someone-else' }), event({ path: 'https://x.test/' }),
    event({ kind: 'return', away: 5 }), event({ kind: 'return', visit: VISIT }), null, 'x', 7,
  ]
  assert.deepEqual(readSponsorEvents({ events: bad }, NOW), [])
  for (const body of [null, 'x', {}, { events: 'x' }]) assert.deepEqual(readSponsorEvents(body, NOW), [])
  assert.equal(readSponsorEvents({ events: Array.from({ length: 50 }, () => event({})) }, NOW).length, 20)
  assert.equal(readSponsorEvents({ events: [event({ ago: 9e9, visit: 'x' })] }, NOW)[0].at, '2026-12-31T05:59:00.000Z')
  assert.equal(readSponsorEvents({ events: [event({ path: '/papers?q=me@x.test' })] }, NOW)[0].path, '/papers')
})

test('the device, and programs that are nobody', () => {
  assert.equal(screenOf('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/143 Mobile Safari/537.36'), 'phone')
  assert.equal(screenOf('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148 Safari/604.1'), 'phone')
  assert.equal(screenOf('Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/143 Safari/537.36'), 'tablet')
  assert.equal(screenOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143 Safari/537.36'), 'computer')
  for (const agent of [null, '', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'curl/8', 'HeadlessChrome/143']) assert.equal(screenOf(agent), null)
})

test('the advertiser can see a visitor came from here and from which space, and nothing about the person', () => {
  for (const place of SPONSOR_PLACES) {
    for (const sponsor of sponsorsFor(place)) {
      const url = new URL(sponsor.href)
      assert.equal(url.searchParams.get('utm_source'), 'quizspacee')
      assert.equal(url.searchParams.get('utm_content'), place)
      assert.deepEqual([...url.searchParams.keys()].sort(), ['utm_campaign', 'utm_content', 'utm_medium', 'utm_source'])
    }
  }
  const ids = allSponsors().map((sponsor) => sponsor.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const id of ids) assert.match(id, /^[a-z0-9-]{2,60}$/)
})

test('times and shares in words', () => {
  assert.deepEqual([null, 0, 45, 60, 200, 7500, 86_400, 200_000].map(duration), ['–', '0 sec', '45 sec', '1 min', '3 min 20 sec', '2 h 5 min', '1 day', '2 days'])
  assert.deepEqual([percent(0, 0), percent(1, 3), percent(12, 690)], ['–', '33.3', '1.7'])
})
