import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HOST, rulesForStage, toCloudflare } from './cache-rules'
import { differences, isManaged, planCacheRules, purgeBody, sameExpression, type LiveRule } from './plan'

const ours = toCloudflare(rulesForStage(1)).rules
const mine = (rule: (typeof ours)[number], id: string): LiveRule => ({ ...rule, id, version: '3', last_updated: '2026-10-08T00:00:00Z' })
const theirs: LiveRule = { id: 'abc', description: 'cache images for a day', expression: '(http.host eq "quizspace.unknowniitians.com")', action: 'set_cache_settings', action_parameters: { cache: true }, enabled: true, version: '1', last_updated: 'x' }

test('an empty zone gets exactly our rules', () => {
  const plan = planCacheRules([], ours, { keepOthers: false })
  assert.deepEqual(plan.problems, [])
  assert.equal(plan.rules.length, ours.length)
  assert.deepEqual(plan.keptOthers, [])
})

test('applying again replaces our own rules and leaves nothing duplicated', () => {
  const plan = planCacheRules(ours.map((rule, at) => mine(rule, `id${at}`)), ours, { keepOthers: false })
  assert.deepEqual(plan.problems, [])
  assert.equal(plan.removed.length, ours.length)
  assert.equal(plan.rules.length, ours.length)
})

test("somebody else's rule is never deleted by accident: the plan stops until it has been seen", () => {
  const plan = planCacheRules([theirs, ...ours.map((rule, at) => mine(rule, `id${at}`))], ours, { keepOthers: false })
  assert.equal(plan.problems.length, 1)
  assert.match(plan.problems[0], /cache images for a day/)
  const agreed = planCacheRules([theirs, ...ours.map((rule, at) => mine(rule, `id${at}`))], ours, { keepOthers: true })
  assert.deepEqual(agreed.problems, [])
  assert.equal((agreed.rules[0] as LiveRule).id, 'abc', 'theirs stay first, ours after (the last rule wins)')
  assert.equal((agreed.rules[0] as LiveRule).version, undefined, 'read-only fields are not sent back')
  assert.equal(agreed.rules.length, 1 + ours.length)
})

test('more rules than the Free plan allows is refused', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ ...theirs, id: `o${i}` }))
  assert.match(planCacheRules(many, ours, { keepOthers: true }).problems.join(' '), /allows 10/)
})

test('a rule that is not limited to this site is refused', () => {
  const loose = [{ ...ours[0], expression: '(starts_with(http.request.uri.path, "/pyq/"))' }]
  assert.match(planCacheRules([], loose, { keepOthers: false }).problems.join(' '), /rest of the zone/)
})

test('which rules are ours', () => {
  for (const rule of ours) assert.equal(isManaged(rule), true)
  assert.equal(isManaged(theirs), false)
})

test('what Cloudflare holds afterwards is compared with what was sent', () => {
  const held = ours.map((rule, at) => ({ ...mine(rule, `id${at}`), expression: rule.expression.replace(/\) and \(/g, ')  and  (') }))
  assert.deepEqual(differences(ours, held), [], 'spacing alone is not a difference')
  const tampered = held.map((rule, at) => (at === 0 ? { ...rule, expression: '(true)' } : rule))
  assert.match(differences(ours, tampered).join('\n'), /expression differs/)
  assert.match(differences(ours, held.slice(1)).join('\n'), /sent \d+ rules/)
  assert.match(differences(ours, held.map((rule) => ({ ...rule, enabled: false }))).join('\n'), /switched off/)
  assert.equal(sameExpression('(a   and b)', '(a and b)'), true)
})

test('settings handed back with the keys in another order are not a difference', () => {
  const reordered = ours.map((rule, at) => ({
    ...mine(rule, `id${at}`),
    action_parameters: Object.fromEntries(Object.entries(rule.action_parameters as Record<string, unknown>).reverse()),
  }))
  assert.deepEqual(differences(ours, reordered), [])
  assert.match(differences(ours, reordered.map((r) => ({ ...r, action_parameters: { cache: false } }))).join('\n'), /settings differ/)
})

test('purge requests are checked before they are sent', () => {
  assert.deepEqual(purgeBody({ everything: true }), { purge_everything: true })
  assert.deepEqual(purgeBody({ prefixes: ['/exam/', `https://${HOST}/pyq/java`, 'pyq/x'] }), { prefixes: [`${HOST}/exam/`, `${HOST}/pyq/java`, `${HOST}/pyq/x`] })
  assert.deepEqual(purgeBody({ files: [`https://${HOST}/`] }), { files: [`https://${HOST}/`] })
  assert.throws(() => purgeBody({}), /exactly one/)
  assert.throws(() => purgeBody({ everything: true, prefixes: ['/x'] }), /exactly one/)
  assert.throws(() => purgeBody({ files: ['https://www.unknowniitians.com/'] }), /must be a full/)
  assert.throws(() => purgeBody({ files: Array.from({ length: 101 }, (_, i) => `https://${HOST}/${i}`) }), /100/)
  assert.throws(() => purgeBody({ prefixes: ['/x?a=1'] }), /query/)
})
