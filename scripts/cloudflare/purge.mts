/**
 * Clears Cloudflare's copies. Does nothing unless you add --apply.
 *
 *   npx tsx scripts/cloudflare/purge.mts --everything --apply            every copy (what a deploy does)
 *   npx tsx scripts/cloudflare/purge.mts --prefix=/pyq/java,/exam --apply   everything under those addresses, with every query string
 *   npx tsx scripts/cloudflare/purge.mts --files=https://quizspace.unknowniitians.com/ --apply
 *
 * Free plan limits (documented by Cloudflare): 5 purge requests a minute, 100 files or prefixes in one request. Needs a token with
 * Zone > Cache Purge > Purge (CLOUDFLARE_PURGE_TOKEN).
 *
 * Why it matters: a page kept at the edge does not hear about a new paper, a corrected question or a new release until its lifetime
 * (15 minutes to a day, set by the page) runs out. A purge says so at once.
 */
import { purgeBody } from '../../src/lib/edge/plan.ts'
import { cloudflare, describeErrors, settings } from './api.mts'

const flag = (name: string) => process.argv.includes(`--${name}`)
const list = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=').split(',').filter(Boolean)

let body
try {
  body = purgeBody({ everything: flag('everything'), files: list('files'), prefixes: list('prefix') })
} catch (error) {
  console.error(String(error instanceof Error ? error.message : error))
  process.exit(2)
}

console.log(`${flag('apply') ? 'PURGE' : 'DRY RUN'}: ${JSON.stringify(body)}`)
if (!flag('apply')) {
  console.log('Nothing was sent. Add --apply to purge.')
  process.exit(0)
}
if (!settings.purgeToken) {
  console.error('No token. Put CLOUDFLARE_PURGE_TOKEN in .env.local (a token with Zone > Cache Purge > Purge on unknowniitians.com).')
  process.exit(2)
}
const reply = await cloudflare('POST', `/zones/${settings.zone}/purge_cache`, settings.purgeToken, body)
if (!reply.ok) {
  console.error(`Cloudflare refused: ${describeErrors(reply)}`)
  process.exit(1)
}
console.log('Purge accepted. (It can take a few seconds to reach every edge; check cf-cache-status is no longer HIT.)')
