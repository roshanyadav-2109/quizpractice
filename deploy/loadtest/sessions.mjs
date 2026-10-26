// Oracle, as root, from a release folder (for the site's own cookie code): makes N test students on our GoTrue and signs each in,
// printing [{i, userId, cookie}]. Each gets its own address from the test range 198.18.0.0/15, so GoTrue's per-address limits see
// separate visitors. No e-mail is sent (admin calls only).
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(`${process.cwd()}/`)
const { createChunks, stringToBase64URL } = require('./node_modules/@supabase/ssr/dist/main/utils/index.js')
const COOKIE = 'sb-jvoktnrdhkpjfceohkfv-auth-token'
const API = 'http://127.0.0.1:8000'
const env = Object.fromEntries(
  fs.readFileSync('/srv/supabase/.env', 'utf8').split('\n').filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^'(.*)'$/, '$1')]),
)
const n = Number(process.argv[2])

async function call(path, key, body, ip) {
  const r = await fetch(API + path, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify(body),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(j).slice(0, 200)}`)
  return j
}

const out = []
async function one(i) {
  const email = `loadtest-${i}@quizspacee.com`
  const ip = `198.18.${Math.floor(i / 250)}.${(i % 250) + 1}`
  const user = await call('/auth/v1/admin/users', env.SERVICE_ROLE_KEY, { email, email_confirm: true, user_metadata: { full_name: `Load Test ${i}` } }, ip)
  const link = await call('/auth/v1/admin/generate_link', env.SERVICE_ROLE_KEY, { type: 'magiclink', email }, ip)
  const session = await call('/auth/v1/verify', env.ANON_KEY, { type: 'magiclink', token_hash: link.hashed_token }, ip)
  if (!session.access_token) throw new Error(`no session for ${email}`)
  const cookie = createChunks(COOKIE, 'base64-' + stringToBase64URL(JSON.stringify(session))).map((c) => `${c.name}=${c.value}`).join('; ')
  out.push({ i, userId: user.id, cookie })
}
for (let s = 1; s <= n; s += 10) await Promise.all(Array.from({ length: Math.min(10, n - s + 1) }, (_, k) => one(s + k)))
process.stdout.write(JSON.stringify(out))
console.error(`${out.length} test students made and signed in`)
