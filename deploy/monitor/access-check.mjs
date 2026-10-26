// Hostinger (qs-monitor-access.service, 127.0.0.1:3021): Caddy asks it about every request to backend.quizspacee.com (forward_auth).
// It answers 200 only for a Cloudflare Access sign-in of the one allowed address: the request's Cf-Access-Jwt-Assertion must be
// signed by our Cloudflare Access team's keys, for this application (its AUD tag), unexpired, with that email. Anything else, or no
// settings yet, gets 403: the dashboard stays closed until Access is set up (deploy/monitor/README.md).
import http from 'node:http'
import crypto from 'node:crypto'

const TEAM = process.env.CF_TEAM // <team>.cloudflareaccess.com
const AUD = process.env.CF_AUD // the Access application's AUD tag
const EMAIL = (process.env.ALLOWED_EMAIL ?? '').toLowerCase()
let keys = { at: 0, byKid: new Map() }

async function key(kid) {
  if (Date.now() - keys.at > 3600_000 || !keys.byKid.has(kid)) {
    const res = await fetch(`https://${TEAM}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(5000) })
    const { keys: list } = await res.json()
    keys = { at: Date.now(), byKid: new Map(list.map((k) => [k.kid, crypto.createPublicKey({ key: k, format: 'jwk' })])) }
  }
  return keys.byKid.get(kid)
}

async function allowed(token) {
  if (!TEAM || !AUD || !EMAIL || !token) return false
  const [h, p, s] = token.split('.')
  if (!s) return false
  const head = JSON.parse(Buffer.from(h, 'base64url'))
  const body = JSON.parse(Buffer.from(p, 'base64url'))
  if (head.alg !== 'RS256') return false
  const pub = await key(head.kid)
  if (!pub || !crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), pub, Buffer.from(s, 'base64url'))) return false
  const now = Date.now() / 1000
  const aud = Array.isArray(body.aud) ? body.aud : [body.aud]
  return body.iss === `https://${TEAM}` && aud.includes(AUD) && body.exp > now && (body.nbf ?? 0) <= now + 60
    && String(body.email ?? '').toLowerCase() === EMAIL
}

http.createServer(async (req, res) => {
  let ok = false
  try {
    ok = await allowed(req.headers['cf-access-jwt-assertion'])
  } catch {
    ok = false
  }
  res.writeHead(ok ? 200 : 403, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
  res.end(ok ? 'ok' : 'Not allowed.')
}).listen(3021, '127.0.0.1')
