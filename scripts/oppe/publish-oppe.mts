/**
 * Publishes the imported OPPE papers (every paper import-oppe.mts wrote, still a draft), then
 * clears the site's cache so they show at once.
 *
 *   npx tsx scripts/oppe/publish-oppe.mts            # list what would be published
 *   npx tsx scripts/oppe/publish-oppe.mts --commit   # publish
 *
 * Run it only once the OPPE code is live on the site (see docs/oppe-practice.md): the code
 * before it lists every published paper but cannot open a coding question.
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
 */
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'

const COMMIT = process.argv.includes('--commit')
const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]),
)
const headers = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }
const FILTER = 'notes=like.oppe-import:*&status=eq.draft'

const drafts: { id: string; title: string }[] = await (await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/question_papers?select=id,title&${FILTER}&order=title`, { headers })).json()
console.log(`${drafts.length} OPPE drafts:\n${drafts.map((p) => `  ${p.title}`).join('\n')}`)
if (!COMMIT || !drafts.length) {
  if (drafts.length) console.log('\nListed only. Add --commit to publish.')
  process.exit(0)
}

const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/question_papers?${FILTER}`, { method: 'PATCH', headers, body: JSON.stringify({ status: 'published' }) })
if (!res.ok) throw new Error(`publish failed: ${res.status} ${(await res.text()).slice(0, 300)}`)
console.log(`\npublished ${(await res.json()).length} papers`)

// The site caches its catalogue; clear it so the papers, menus and counts show now.
execSync('node scripts/refresh-cache.mjs catalogue search solutions', { stdio: 'inherit' })
