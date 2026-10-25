// Oracle: tries a release for our own Supabase on the staging copy (staging.sh) before the switch (docs/self-hosted-supabase.md).
// Run from that release's folder, so the site's own cookie code is used:
//
//   cd /srv/quizspace/releases/<release> && sudo node /srv/supabase/staging-test.mjs <email>
//
// 1. the browser's code names our address and not the cloud's; 2. public pages answer as on the live site (a dozen, never question
// pages in bulk, never the trap); 3. signed in as <email> on ours (a magic link made and used at once, no email sent): the account,
// signed-in pages, an attempt marked and saved, its result page, the admin and teacher pages, a Java run; then signed out.
// Everything it writes goes to our own Supabase, which before the move holds a rehearsal copy.
import fs from 'node:fs'
import { execSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(`${process.cwd()}/`)
const { createChunks, stringToBase64URL } = require('./node_modules/@supabase/ssr/dist/main/utils/index.js')
const COOKIE = 'sb-jvoktnrdhkpjfceohkfv-auth-token'
const STAGING = 'http://127.0.0.1:3190'
const LIVE = 'https://quizspacee.com'
const API = 'http://127.0.0.1:8000'
const email = process.argv[2]
const env = Object.fromEntries(
  fs.readFileSync('/srv/supabase/.env', 'utf8').split('\n').filter((l) => l.includes('='))
    // Each value is in single quotes there (keys.mjs), as Docker reads them.
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^'(.*)'$/, '$1')]),
)
let failures = 0
const ok = (m) => console.log(`ok    ${m}`)
const bad = (m) => {
  failures++
  console.log(`FAIL  ${m}`)
}
const page = (path, init = {}) => fetch(STAGING + path, { redirect: 'manual', ...init, headers: { Host: 'quizspacee.com', ...(init.headers ?? {}) } })
const title = (html) => (html.match(/<title>([^<]*)<\/title>/) ?? [])[1] ?? ''

// 1. The browser's code.
const chunks = execSync('grep -rl "api.quizspacee.com" .next/static | wc -l; grep -rl "jvoktnrdhkpjfceohkfv.supabase.co" .next/static | wc -l || true')
  .toString().trim().split('\n').map(Number)
chunks[0] > 0 && chunks[1] === 0
  ? ok(`the browser's code names api.quizspacee.com (${chunks[0]} files) and never the cloud`)
  : bad(`browser code: ${chunks[0]} files name api.quizspacee.com, ${chunks[1]} the cloud`)

// 2. Public pages, staging against live.
const sitemap = await (await page('/sitemap.xml')).text()
const listed = [...sitemap.matchAll(/<loc>https:\/\/quizspacee\.com([^<]*)<\/loc>/g)].map((m) => m[1])
const pick = (re, n) => listed.filter((p) => re.test(p) && !p.includes('all-questions')).slice(0, n)
const paths = [
  ...new Set(['/', '/about', '/mock-test', '/quiz-practice', '/answer-key', '/subjects', '/weekwise', '/browse',
    ...pick(/^\/pyq\/[^/]+$/, 2), ...pick(/^\/pyq\/[^/]+\/[^/]+$/, 1), ...pick(/^\/pyq\/[^/]+\/[^/]+\/[^/]+$/, 1), ...pick(/^\/program\//, 1)]),
]
for (const path of paths) {
  const [s, l] = await Promise.all([page(path), fetch(LIVE + path, { redirect: 'manual' })])
  const [st, lt] = [title(await s.text()), title(await l.text())]
  s.status === l.status && st === lt ? ok(`${path}: ${s.status}, "${st.slice(0, 60)}"`) : bad(`${path}: staging ${s.status} "${st}", live ${l.status} "${lt}"`)
}

// 3. Signed in on ours.
const service = env.SERVICE_ROLE_KEY
const anon = env.ANON_KEY
const call = (path, key, init = {}) =>
  fetch(API + path, { ...init, headers: { apikey: key, Authorization: `Bearer ${init.bearer ?? key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } })
const link = await (await call('/auth/v1/admin/generate_link', service, { method: 'POST', body: JSON.stringify({ type: 'magiclink', email }) })).json()
const session = await (await call('/auth/v1/verify', anon, { method: 'POST', body: JSON.stringify({ type: 'magiclink', token_hash: link.hashed_token }) })).json()
if (!session.access_token) {
  bad(`could not sign in on ours: ${JSON.stringify(session).slice(0, 200)}`)
  process.exit(1)
}
const cookie = createChunks(COOKIE, 'base64-' + stringToBase64URL(JSON.stringify(session))).map((c) => `${c.name}=${c.value}`).join('; ')
const signed = (path, init = {}) => page(path, { ...init, headers: { Cookie: cookie, ...(init.headers ?? {}) } })

const me = await (await signed('/api/me')).json()
me.profile?.email === email ? ok(`signed in: /api/me knows ${email} (staff ${me.profile.staff}, teacher ${me.profile.teacher})`) : bad(`/api/me: ${JSON.stringify(me).slice(0, 200)}`)
for (const path of ['/dashboard', '/mistakes']) {
  const r = await signed(path)
  r.status === 200 ? ok(`${path}: 200 signed in`) : bad(`${path}: ${r.status}`)
}

const sets = await (await call('/rest/v1/question_sets?select=id&limit=1', service)).json()
const marked = await signed('/api/attempts', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: 'https://quizspacee.com' },
  body: JSON.stringify({ setId: sets[0].id, mode: 'exam', responses: {}, durationSeconds: 5 }),
})
const result = await marked.json().catch(() => ({}))
if (marked.status === 200 && result.saved && result.attemptId) {
  ok(`an attempt marked and saved (${result.attemptId})`)
  const r = await signed(`/result/${result.attemptId}`)
  r.status === 200 ? ok('its result page: 200') : bad(`its result page: ${r.status}`)
} else bad(`attempt: ${marked.status} ${JSON.stringify(result).slice(0, 200)}`)

for (const [path, wanted] of [['/admin', me.profile?.staff], ['/teach', me.profile?.teacher]]) {
  if (!wanted) continue
  const r = await signed(path)
  r.status === 200 ? ok(`${path}: 200`) : bad(`${path}: ${r.status}`)
}

const java = await signed('/api/code/java', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: 'https://quizspacee.com' },
  body: JSON.stringify({ code: 'public class Main { public static void main(String[] a) { System.out.println("staging " + (6 * 7)); } }' }),
})
const ran = await java.text()
java.status === 200 && ran.includes('staging 42') ? ok('a Java run: "staging 42"') : bad(`Java: ${java.status} ${ran.slice(0, 200)}`)

const out = await call('/auth/v1/logout?scope=local', anon, { method: 'POST', bearer: session.access_token })
out.status === 204 ? ok('signed out on ours') : bad(`sign-out: ${out.status}`)
console.log(failures ? `\n${failures} FAILED` : '\nall passed')
process.exit(failures ? 1 : 0)
