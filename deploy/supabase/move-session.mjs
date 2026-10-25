// The move's proof that nobody is signed out (docs/self-hosted-supabase.md): a real sign-in made on the cloud project before the
// copy must work on our own Supabase after it. Run from the repository by move.sh; prints what it checked, never a token.
//
//   take <file>    a sign-in on the cloud for MOVE_TEST_EMAIL (a magic link made and used at once: no email is sent), into <file>
//   check <file>   that sign-in on ours: the cloud's token accepted, the site sees the account, a renewal (a write on ours),
//                  the account's own row through the data API, then signed out again
//   drop <file>    signs that sign-in out on the cloud (after a rehearsal, while the cloud is still writable)
//
// Settings from the environment: CLOUD_URL, CLOUD_ANON_KEY, CLOUD_SERVICE_KEY, MOVE_TEST_EMAIL (take, drop); API_URL, ANON_KEY
// (ours), and SITE_URL with SITE_HOST when the site itself is to be asked who is signed in (check).
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { createChunks, stringToBase64URL } = require(new URL('../../node_modules/@supabase/ssr/dist/main/utils/index.js', import.meta.url).pathname)
const COOKIE = 'sb-jvoktnrdhkpjfceohkfv-auth-token' // SUPABASE_AUTH_COOKIE in src/lib/env.ts

const [command, file] = process.argv.slice(2)
const env = (name) => process.env[name] || fail(`${name} is not set`)
function fail(message) {
  console.log(`FAIL: ${message}`)
  process.exit(1)
}
const ok = (message) => console.log(`ok: ${message}`)
const kid = (token) => JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString()).kid ?? '(none)'
const claims = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())

async function call(url, { key, bearer, method = 'GET', body, headers = {} }) {
  const response = await fetch(url, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${bearer ?? key}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {}
  return { status: response.status, json, text }
}

// The cookie the site's own code writes for a session (@supabase/ssr: base64url, split in pieces when long).
function cookieFor(session) {
  return createChunks(COOKIE, 'base64-' + stringToBase64URL(JSON.stringify(session)))
    .map((chunk) => `${chunk.name}=${chunk.value}`)
    .join('; ')
}

async function siteAccount(session) {
  const response = await fetch(`${env('SITE_URL')}/api/me`, {
    headers: { Cookie: cookieFor(session), ...(process.env.SITE_HOST ? { Host: process.env.SITE_HOST } : {}) },
  })
  const body = await response.json().catch(() => null)
  return { status: response.status, email: body?.profile?.email ?? null }
}

if (command === 'take') {
  const cloud = env('CLOUD_URL')
  const email = env('MOVE_TEST_EMAIL')
  const link = await call(`${cloud}/auth/v1/admin/generate_link`, {
    key: env('CLOUD_SERVICE_KEY'),
    method: 'POST',
    body: { type: 'magiclink', email },
  })
  if (link.status !== 200 || !link.json?.hashed_token) fail(`magic link: ${link.status} ${link.text.slice(0, 200)}`)
  const verified = await call(`${cloud}/auth/v1/verify`, {
    key: env('CLOUD_ANON_KEY'),
    method: 'POST',
    body: { type: 'magiclink', token_hash: link.json.hashed_token },
  })
  const session = verified.json
  if (verified.status !== 200 || !session?.access_token || !session?.refresh_token) fail(`sign-in: ${verified.status} ${verified.text.slice(0, 200)}`)
  fs.writeFileSync(file, JSON.stringify({ takenAt: new Date().toISOString(), session }), { mode: 0o600 })
  ok(`signed in on the cloud as ${session.user.email} (session ${claims(session.access_token).session_id}, key ${kid(session.access_token)})`)
} else if (command === 'check') {
  const api = env('API_URL')
  const key = env('ANON_KEY')
  const { session } = JSON.parse(fs.readFileSync(file, 'utf8'))
  const email = session.user.email
  const cloudKid = kid(session.access_token)

  // 1. The cloud's own token, as a browser holding it would send it.
  if (claims(session.access_token).exp * 1000 > Date.now() + 5000) {
    const user = await call(`${api}/auth/v1/user`, { key, bearer: session.access_token })
    if (user.status !== 200 || user.json?.email !== email) fail(`the cloud's token on ours: ${user.status} ${user.text.slice(0, 200)}`)
    ok(`the cloud's token (key ${cloudKid}) is accepted by ours`)
    if (process.env.SITE_URL) {
      const me = await siteAccount(session)
      if (me.email !== email) fail(`the site with the cloud's sign-in cookie: ${me.status}, account ${me.email}`)
      ok('the site sees the account from the cookie made on the cloud')
    }
  } else console.log("note: the cloud's token has expired (more than an hour old): only the renewal is checked")

  // 2. Renewal: what every browser does within the hour; it writes on ours (the old renewal used up, a new one stored).
  const renewed = await call(`${api}/auth/v1/token?grant_type=refresh_token`, { key, method: 'POST', body: { refresh_token: session.refresh_token } })
  const fresh = renewed.json
  if (renewed.status !== 200 || !fresh?.access_token) fail(`renewal on ours: ${renewed.status} ${renewed.text.slice(0, 200)}`)
  if (kid(fresh.access_token) === cloudKid) fail('the renewed token is signed with the cloud key: ours should sign with its own')
  if (claims(fresh.access_token).session_id !== claims(session.access_token).session_id) fail('the renewal started a new session')
  ok(`renewed on ours: the same session, now signed with our key (${kid(fresh.access_token)})`)

  const user = await call(`${api}/auth/v1/user`, { key, bearer: fresh.access_token })
  if (user.status !== 200 || user.json?.email !== email) fail(`our token: ${user.status}`)
  const row = await call(`${api}/rest/v1/profiles?select=id&id=eq.${user.json.id}`, { key, bearer: fresh.access_token })
  if (row.status !== 200 || row.json?.length !== 1) fail(`the account's own profile through the data API: ${row.status} ${row.text.slice(0, 200)}`)
  ok("our token is accepted, and the data API returns the account's own profile")
  if (process.env.SITE_URL) {
    const me = await siteAccount(fresh)
    if (me.email !== email) fail(`the site with the renewed cookie: ${me.status}, account ${me.email}`)
    ok('the site sees the account from the renewed cookie')
  }

  // 3. Signed out again: the test leaves no session behind on ours.
  const out = await call(`${api}/auth/v1/logout?scope=local`, { key, bearer: fresh.access_token, method: 'POST' })
  if (out.status !== 204) fail(`sign-out on ours: ${out.status} ${out.text.slice(0, 200)}`)
  const again = await call(`${api}/auth/v1/token?grant_type=refresh_token`, { key, method: 'POST', body: { refresh_token: fresh.refresh_token } })
  if (again.status === 200) fail('the session still renews after signing out')
  ok('signed out on ours: the session no longer renews')
} else if (command === 'drop') {
  const cloud = env('CLOUD_URL')
  const key = env('CLOUD_ANON_KEY')
  let { session } = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (claims(session.access_token).exp * 1000 < Date.now() + 5000) {
    const renewed = await call(`${cloud}/auth/v1/token?grant_type=refresh_token`, { key, method: 'POST', body: { refresh_token: session.refresh_token } })
    if (renewed.status !== 200) fail(`renewal on the cloud before signing out: ${renewed.status}`)
    session = renewed.json
  }
  const out = await call(`${cloud}/auth/v1/logout?scope=local`, { key, bearer: session.access_token, method: 'POST' })
  if (out.status !== 204) fail(`sign-out on the cloud: ${out.status} ${out.text.slice(0, 200)}`)
  ok('the test sign-in is signed out on the cloud')
} else {
  fail('usage: move-session.mjs take|check|drop <file>')
}
