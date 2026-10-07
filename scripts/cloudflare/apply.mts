/**
 * Puts the cache rules (src/lib/edge/cache-rules.ts) on Cloudflare. Does nothing to your account unless you add --apply.
 *
 *   npx tsx scripts/cloudflare/apply.mts --print --stage=1             show the rules, touch nothing, no network
 *   npx tsx scripts/cloudflare/apply.mts --stage=0                     dry run: look at the zone, show what would change
 *   npx tsx scripts/cloudflare/apply.mts --stage=0 --apply             do it (stage 0 = one canary page; start here)
 *   npx tsx scripts/cloudflare/apply.mts --stage=1 --apply
 *   npx tsx scripts/cloudflare/apply.mts --remove --apply              take our rules away again (the rollback)
 *
 * Other flags: --keep-others (leave cache rules that somebody else made), --force (skip the preflight check of the live site).
 *
 * Before anything is changed it (1) checks that the live site already has the Caddy cache policy, (2) reads the zone's current
 * cache rules and refuses to go on if there are rules it did not make, (3) saves them to deploy/cloudflare/backups/. After it
 * changes them it reads them back and compares. Cloudflare replaces the whole list at once, so this is never skipped.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rulesForStage, toCloudflare, type Stage } from '../../src/lib/edge/cache-rules.ts'
import { differences, planCacheRules, type LiveRule } from '../../src/lib/edge/plan.ts'
import { cloudflare, describeErrors, live, settings } from './api.mts'

const flag = (name: string) => process.argv.includes(`--${name}`)
const value = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1]

const remove = flag('remove')
const stageText = value('stage')
if (!remove && !['0', '1', '2'].includes(stageText ?? '')) {
  console.error('Say which stage: --stage=0 (one canary page), --stage=1 (the public pages), --stage=2 (and their navigation payloads); or --remove.')
  process.exit(2)
}
const stage = Number(stageText ?? '0') as Stage
const desired = remove ? [] : toCloudflare(rulesForStage(stage)).rules

if (flag('print')) {
  console.log(JSON.stringify({ rules: desired }, null, 2))
  process.exit(0)
}

const apply = flag('apply')
const token = settings.cacheToken
if (!token) {
  console.error('No token. Put CLOUDFLARE_CACHE_TOKEN in .env.local (a token with Zone > Cache Rules > Edit on unknowniitians.com).')
  process.exit(2)
}

console.log(`${apply ? 'APPLY' : 'DRY RUN'}: ${remove ? 'remove our cache rules' : `stage ${stage} (${desired.length} rule${desired.length === 1 ? '' : 's'})`} on zone ${settings.zone}`)

// 1. The live site must already behave as the rules assume.
if (!remove && stage >= 1 && !flag('force')) {
  const missing = await live(`/pyq/__edge-preflight-${Date.now().toString(36)}`)
  if (missing.status !== 404 || !/no-store/i.test(missing.cacheControl)) {
    console.error(
      `\nPreflight failed: a page that does not exist answers ${missing.status} with Cache-Control "${missing.cacheControl}" instead of no-store.\n` +
        'The Caddy cache policy (deploy/vps/quizspace.caddy) is not on the server yet, so "not found" pages would be kept by Cloudflare. Deploy it first, or use --force if you know better.',
    )
    process.exit(1)
  }
  if (stage >= 2) {
    const mismatch = await live('/pyq/java?_rsc=edge-preflight')
    if (mismatch.status !== 308 || !/no-store/i.test(mismatch.cacheControl) || /_rsc/i.test(mismatch.location) || !mismatch.location.startsWith('/pyq/java')) {
      console.error(
        `\nPreflight failed: a page request carrying a navigation hash but no RSC header answers ${mismatch.status} (to "${mismatch.location}"), not a permanent redirect to the clean address.\n` +
          'Stage 2 depends on that guard in Caddy; without it a copied hash could replace a navigation payload. Deploy the Caddy policy first.',
      )
      process.exit(1)
    }
  }
  console.log('preflight: the live site has the cache policy (errors are no-store' + (stage >= 2 ? ', a navigation hash without its header is redirected to the clean address' : '') + ')')
}

// 2. What the zone has now.
const entry = `/zones/${settings.zone}/rulesets/phases/http_request_cache_settings/entrypoint`
const current = await cloudflare<{ rules?: LiveRule[] }>('GET', entry, token)
let existing: LiveRule[] = []
if (current.ok) existing = current.result?.rules ?? []
else if (current.status !== 404) {
  console.error(`\nCould not read the zone's cache rules: ${describeErrors(current)}`)
  process.exit(1)
}

const plan = planCacheRules(existing, desired, { keepOthers: flag('keep-others') })
console.log(`\nthe zone has ${existing.length} cache rule(s) now: ${plan.removed.length} of ours, ${plan.keptOthers.length} other`)
for (const rule of plan.removed) console.log(`  - remove  ${rule.ref ?? rule.id}`)
for (const rule of plan.added) console.log(`  + add     ${rule.ref}   ${rule.expression.length} characters`)
for (const rule of plan.keptOthers) console.log(`  = keep    ${rule.description ?? rule.id}`)
if (plan.problems.length) {
  console.error(`\nNot going on:\n${plan.problems.map((p) => `  * ${p}`).join('\n')}`)
  process.exit(1)
}
if (!apply) {
  console.log('\nDry run only. Nothing was changed. Add --apply to do it.')
  process.exit(0)
}

// 3. Save what is there, replace, read back.
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const dir = fileURLToPath(new URL('../../deploy/cloudflare/backups/', import.meta.url))
mkdirSync(dir, { recursive: true })
const backup = `${dir}cache-rules-before-${stamp}.json`
writeFileSync(backup, JSON.stringify({ zone: settings.zone, rules: existing }, null, 2))
console.log(`\nsaved the zone's current cache rules to ${backup}`)

const put = await cloudflare('PUT', entry, token, { rules: plan.rules })
if (!put.ok) {
  console.error(`\nCloudflare refused the change: ${describeErrors(put)}\nNothing was changed (the call is all or nothing).`)
  process.exit(1)
}
const after = await cloudflare<{ rules?: LiveRule[] }>('GET', entry, token)
const wrong = differences(desired, after.result?.rules ?? [])
if (wrong.length) {
  console.error(`\nThe change went in but Cloudflare holds something different from what was sent:\n${wrong.map((w) => `  * ${w}`).join('\n')}`)
  process.exit(1)
}
console.log(`\nDone: ${desired.length} rule(s) are on Cloudflare and read back exactly as sent.`)
if (!remove) {
  console.log(
    stage === 0
      ? '\nNext: prove it keeps a page.   curl -s -o /dev/null -D - -A "Mozilla/5.0" https://quizspace.unknowniitians.com/about | grep -i cf-cache-status   (run twice: MISS, then HIT)\nIf the second answer is never HIT, stop here and read deploy/cloudflare/README.md ("If the canary never hits").'
      : '\nNext: watch it.   deploy/cloudflare/README.md ("After applying") lists what to look at.',
  )
}
