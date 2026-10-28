import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

/**
 * The users sheet's script (docs/sheet-sync/Code.gs.template) runs in Google Apps Script, not here; its arithmetic is
 * the part above "end pure helpers", which touches nothing of Google's. That part is loaded as it is and checked.
 */
const source = readFileSync(join(process.cwd(), 'docs/sheet-sync/Code.gs.template'), 'utf8')
const pure = source.slice(0, source.indexOf('/* ---------------------------------------------------------------- end pure helpers */'))
const g = vm.runInNewContext(
  `${pure}\n;({ SITE_HEAD, ALL_HEAD, headFor, dateColumnsFor, siteRow, mergeSiteRow, settled, firstSource, leadScore, aggregate, buildAllRows })`,
  {},
) as {
  SITE_HEAD: string[]
  ALL_HEAD: string[]
  headFor: (site: string) => string[]
  dateColumnsFor: (site: string) => string[]
  siteRow: (site: string, user: Record<string, unknown>) => unknown[]
  mergeSiteRow: (old: unknown[], next: unknown[]) => unknown[]
  settled: (row: unknown[]) => unknown[]
  firstSource: (bySite: Record<string, unknown[] | undefined>) => string
  leadScore: (bySite: Record<string, unknown[] | undefined>, now: number) => [string, string]
  aggregate: (email: string, bySite: Record<string, unknown[] | undefined>, record: unknown, now: number) => unknown[]
  buildAllRows: (tabs: Record<string, unknown[][]>, groups: Map<string, unknown>, now: number) => unknown[][]
}

/** A value from the script's own realm as plain JSON, so it compares by content. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown[]
const NOW = Date.parse('2026-10-29T12:00:00Z')
const daysBefore = (n: number) => new Date(NOW - n * 86_400_000).toISOString()

const qsUser = (more: Record<string, unknown> = {}) => ({
  email: 'A@x.com ',
  name: 'A',
  phone: null,
  created_at: '2026-10-01T10:00:00Z',
  last_login: '2026-10-28T10:00:00Z',
  provider: 'google',
  role: 'student',
  source: 'whatsapp',
  landing: '/pyq/maths-1',
  last_active: daysBefore(1),
  days_active: 9,
  papers_submitted: 12,
  brought_in: 2,
  preparing_for: 'Mathematics for Data Science II · Quiz 1',
  weakest_subject: 'Statistics for Data Science II · 38% (42 answered)',
  ...more,
})
const mainUser = (more: Record<string, unknown> = {}) => ({
  email: 'a@x.com',
  name: 'A',
  phone: '+91 9',
  created_at: '2026-09-01T10:00:00Z',
  last_login: daysBefore(20),
  provider: 'google',
  role: 'student',
  source: 'yt-maths1',
  landing: '/iitm-bs',
  brought_in: 0,
  bought: null,
  paid_total: null,
  started_paying: null,
  started_paying_on: null,
  ...more,
})

test('the new columns come after every existing one, so nothing moves', () => {
  assert.deepEqual(plain(g.headFor('erp')), plain(g.SITE_HEAD))
  assert.deepEqual(plain(g.headFor('oppe')), plain(g.SITE_HEAD))
  assert.deepEqual(plain(g.headFor('quizspace')).slice(0, 7), plain(g.SITE_HEAD))
  assert.deepEqual(plain(g.headFor('quizspace')).slice(7), [
    'Source', 'Landing page', 'Last active', 'Days active', 'Papers submitted', 'Brought in', 'Preparing for', 'Weakest subject',
  ])
  assert.deepEqual(plain(g.headFor('main')).slice(7), [
    'Source', 'Landing page', 'Brought in', 'Bought', 'Paid total (₹)', 'Started paying, not finished', 'Started paying on',
  ])
  assert.deepEqual(plain(g.ALL_HEAD).slice(0, 12), [
    'Email', 'Name', 'Phone', 'ERP', 'Main', 'Quiz Space', 'OPPE', 'In Google group', 'Google group address', 'Group status', 'First seen', 'Last login',
  ])
  assert.deepEqual(plain(g.ALL_HEAD).slice(12), ['First source', 'Lead score', 'Why'])
  assert.deepEqual(plain(g.dateColumnsFor('quizspace')), ['D', 'E', 'J'])
  assert.deepEqual(plain(g.dateColumnsFor('main')), ['D', 'E', 'N'])
  assert.deepEqual(plain(g.dateColumnsFor('erp')), ['D', 'E'])
})

test('a sent person becomes a row: dates as dates, numbers as numbers, nothing invented', () => {
  const row = g.siteRow('quizspace', qsUser())
  assert.equal(row.length, 15)
  assert.equal(row[0], 'a@x.com')
  assert.equal((row[9] as Date).getTime(), Date.parse(daysBefore(1)))
  assert.deepEqual(plain(row.slice(10, 13)), [9, 12, 2])
  assert.equal(row[7], 'whatsapp')
  assert.equal(row[14], 'Statistics for Data Science II · 38% (42 answered)')
  // An ERP or OPPE person has the seven account columns only.
  assert.equal(g.siteRow('erp', qsUser()).length, 7)
  // Empty values are empty cells; a paid total stays a number.
  const main = g.siteRow('main', mainUser({ paid_total: 4392.9 }))
  assert.equal(main[11], 4392.9)
  assert.equal(main[10], '')
  assert.equal(main[13], '')
})

test('a message without the new fields keeps the sheet\'s; one with them, even empty, replaces them', () => {
  const old = g.settled(g.siteRow('quizspace', qsUser()))
  const bare = g.siteRow('quizspace', { email: 'a@x.com', last_login: '2026-10-29T09:00:00Z' })
  const kept = g.mergeSiteRow(old, bare)
  assert.deepEqual(plain(kept.slice(7)), plain(old.slice(7)))
  assert.equal((kept[4] as Date).getTime(), Date.parse('2026-10-29T09:00:00Z'))
  const fresh = g.mergeSiteRow(old, g.siteRow('quizspace', qsUser({ papers_submitted: 13, weakest_subject: null })))
  assert.equal(fresh[11], 13)
  assert.equal(fresh[14], '')
  assert.equal(g.settled(g.mergeSiteRow(old, bare)).includes(undefined), false)
})

test('first source: the earliest site, with how they came, or why it is not known', () => {
  const qs = g.settled(g.siteRow('quizspace', qsUser()))
  const main = g.settled(g.siteRow('main', mainUser()))
  assert.equal(g.firstSource({ quizspace: qs, main }), 'Main site · yt-maths1')
  assert.equal(g.firstSource({ quizspace: qs }), 'Quiz Space · whatsapp')
  const older = g.settled(g.siteRow('quizspace', qsUser({ source: null, created_at: '2026-01-01T00:00:00Z' })))
  assert.equal(g.firstSource({ quizspace: older, main }), 'Quiz Space · before tracking began')
  const erp = g.settled(g.siteRow('erp', { email: 'a@x.com', created_at: '2025-01-01T00:00:00Z' }))
  assert.equal(g.firstSource({ erp, quizspace: qs }), 'ERP · not tracked')
  assert.equal(g.firstSource({}), '')
})

test('lead score follows its rules exactly, at their edges', () => {
  const qs = (more: Record<string, unknown>) => g.settled(g.siteRow('quizspace', qsUser(more)))
  const main = (more: Record<string, unknown>) => g.settled(g.siteRow('main', mainUser(more)))
  // Hot: an unfinished checkout in the last 30 days.
  const checkout = { started_paying: 'MAD 1 Theory · ₹349', started_paying_on: daysBefore(30) }
  assert.deepEqual(plain(g.leadScore({ main: main(checkout) }, NOW)), ['Hot', 'Started paying 30 days ago, not finished: MAD 1 Theory · ₹349'])
  assert.equal(g.leadScore({ main: main({ ...checkout, started_paying_on: daysBefore(31) }) }, NOW)[0], 'Cold')
  // Hot: active in 3 days, weakest under 50%, bought nothing.
  assert.deepEqual(plain(g.leadScore({ quizspace: qs({ last_active: daysBefore(3) }) }, NOW)), [
    'Hot',
    'Active on Quiz Space 3 days ago, weakest Statistics for Data Science II · 38% (42 answered), has bought nothing',
  ])
  // Not Hot when they bought something, or are at 50%, or were active 4 days ago: Warm instead.
  assert.equal(g.leadScore({ quizspace: qs({ last_active: daysBefore(1) }), main: main({ bought: 'Crash Course' }) }, NOW)[0], 'Warm')
  assert.equal(g.leadScore({ quizspace: qs({ weakest_subject: 'Maths · 50% (20 answered)' }) }, NOW)[0], 'Warm')
  assert.deepEqual(plain(g.leadScore({ quizspace: qs({ last_active: daysBefore(4) }) }, NOW)), ['Warm', 'Active on Quiz Space 4 days ago'])
  // No weakest subject known: never Hot on that rule.
  assert.equal(g.leadScore({ quizspace: qs({ weakest_subject: null }) }, NOW)[0], 'Warm')
  // Warm from a main-site login in 7 days; Cold after.
  assert.deepEqual(plain(g.leadScore({ main: main({ last_login: daysBefore(7) }) }, NOW)), ['Warm', 'Logged in to the main site 7 days ago'])
  assert.deepEqual(plain(g.leadScore({ quizspace: qs({ last_active: daysBefore(8) }), main: main({ last_login: daysBefore(8) }) }, NOW)), ['Cold', ''])
  assert.equal(g.leadScore({ quizspace: qs({ last_active: new Date(NOW).toISOString() }) }, NOW)[1].includes('today'), true)
})

test('"all unique" keeps its twelve columns in place and adds first source and lead score', () => {
  const tabs = {
    quizspace: [g.settled(g.siteRow('quizspace', qsUser()))],
    main: [g.settled(g.siteRow('main', mainUser()))],
    erp: [],
    oppe: [],
  }
  const rows = g.buildAllRows(tabs, new Map([['a@x.com', { group_email: 'ui-announcements-01@unknowniitians.com', status: 'added' }]]), NOW)
  assert.equal(rows.length, 1)
  const row = rows[0]
  assert.equal(row.length, 15)
  assert.deepEqual(plain(row.slice(0, 10)), ['a@x.com', 'A', '+91 9', 'No', 'Yes', 'Yes', 'No', 'Yes', 'ui-announcements-01@unknowniitians.com', 'added'])
  assert.equal((row[10] as Date).getTime(), Date.parse('2026-09-01T10:00:00Z'))
  assert.deepEqual(plain(row.slice(12)), [
    'Main site · yt-maths1',
    'Hot',
    'Active on Quiz Space 1 day ago, weakest Statistics for Data Science II · 38% (42 answered), has bought nothing',
  ])
})
