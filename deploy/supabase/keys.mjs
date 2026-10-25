#!/usr/bin/env node
// Makes the secrets of Quiz Space's own Supabase (docs/self-hosted-supabase.md) and writes them, with the settings that go
// beside them, as /srv/supabase/.env lines on standard output. Run it on the server, so no secret passes through anyone's laptop:
//
//   umask 077; node keys.mjs https://<cloud-ref>.supabase.co/auth/v1/.well-known/jwks.json > /srv/supabase/.env
//
// The keys:
//   - an HS256 secret, behind the anon and service_role API keys (long-lived JWTs, like Supabase's own);
//   - an ES256 key that signs students' sessions (its public half is published at /auth/v1/.well-known/jwks.json, so the app checks
//     a session without asking the server, as it does with the cloud);
//   - the cloud project's ES256 public key, for checking only: sessions it issued before the move stay valid until they renew
//     (an hour at most), so nobody is signed out by the move.
// Run once. Running it again makes new keys: every API key changes and every session issued here stops being valid.
import { createHmac, generateKeyPairSync, randomBytes } from 'node:crypto'

const cloudJwksUrl = process.argv[2]
if (!cloudJwksUrl) {
  console.error('usage: node keys.mjs <cloud project JWKS URL>')
  process.exit(1)
}

const b64url = (data) => Buffer.from(data).toString('base64url')
const random = (bytes) => randomBytes(bytes).toString('base64url')

function hs256Jwt(payload, secret, kid) {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid }))
  const body = b64url(JSON.stringify(payload))
  const sig = createHmac('sha256', Buffer.from(secret, 'base64url')).update(`${head}.${body}`).digest('base64url')
  return `${head}.${body}.${sig}`
}

const cloud = await fetch(cloudJwksUrl).then((res) => {
  if (!res.ok) throw new Error(`cloud JWKS: HTTP ${res.status}`)
  return res.json()
})
const cloudKeys = (cloud.keys ?? []).filter((key) => key.kty && !key.d)
if (cloudKeys.length === 0) throw new Error('cloud JWKS has no public keys')

const hsSecret = random(48)
const hsKid = `qs-hs256-${random(6)}`
const hsJwk = { kty: 'oct', k: hsSecret, kid: hsKid, alg: 'HS256' }

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const esPrivate = { ...privateKey.export({ format: 'jwk' }), kid: `qs-es256-${random(6)}`, alg: 'ES256', use: 'sig' }
const { d: _secretPart, ...esPublic } = esPrivate

const now = Math.floor(Date.now() / 1000)
const tenYears = 10 * 365 * 24 * 3600
const anonKey = hs256Jwt({ role: 'anon', iss: 'supabase', iat: now, exp: now + tenYears }, hsSecret, hsKid)
const serviceKey = hs256Jwt({ role: 'service_role', iss: 'supabase', iat: now, exp: now + tenYears }, hsSecret, hsKid)

// For auth: exactly one key signs; the rest check.
const jwtKeys = [
  { ...hsJwk, key_ops: ['verify'] },
  { ...esPrivate, key_ops: ['sign', 'verify'] },
  ...cloudKeys.map((key) => ({ ...key, key_ops: ['verify'] })),
]
// For the data API: what it needs to check every token it can be shown.
const jwks = { keys: [hsJwk, esPublic, ...cloudKeys.map(({ key_ops: _ops, ...key }) => key)] }

const lines = {
  POSTGRES_PASSWORD: randomBytes(24).toString('hex'),
  JWT_SECRET: hsSecret,
  JWT_EXPIRY: '3600',
  JWT_KEYS: JSON.stringify(jwtKeys),
  JWT_JWKS: JSON.stringify(jwks),
  ANON_KEY: anonKey,
  SERVICE_ROLE_KEY: serviceKey,
  PG_META_CRYPTO_KEY: random(32),
  API_EXTERNAL_URL: 'https://api.quizspacee.com',
  SITE_URL: 'https://quizspacee.com',
  // As the cloud project's redirect allow list.
  ADDITIONAL_REDIRECT_URLS:
    'https://quizspacee.com/**,https://www.quizspacee.com/**,https://quizspace.unknowniitians.com/**,http://localhost:3000/**',
  GOOGLE_CLIENT_ID: '593547840701-ateg91f10lon8m26g9mbj34lnfi5ne2s.apps.googleusercontent.com',
}
for (const [name, value] of Object.entries(lines)) {
  if (value.includes("'")) throw new Error(`${name} has a quote`)
  console.log(`${name}='${value}'`)
}
