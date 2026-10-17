/**
 * The move from quizspace.unknowniitians.com to quizspacee.com (docs/domain-move-quizspacee.md).
 *
 * Browsers keep sign-in cookies and saved work (paper drafts, whiteboards, theme, music…) per address, so a student who
 * simply followed the old address's 301 would arrive signed out and without them. A returning browser therefore goes
 * through /api/move/export on the old address once (Caddy sends it there): that page hands its saved keys, and a
 * one-time sign-in for its account, to /api/move/import on the new address, which keeps them and goes on to the page.
 *
 * The two addresses are fixed here, not taken from the request or the environment: the export page must only ever post
 * to the real new address, and the import must only ever accept what the real old address sent.
 */
export const OLD_ORIGIN = 'https://quizspace.unknowniitians.com'
export const NEW_ORIGIN = 'https://quizspacee.com'

/** The cookie the old address sets once a browser has been handed over: from then on it gets the plain 301. */
export const MOVED_COOKIE = 'qs_moved'

/** Every key the site keeps in a browser's storage starts with one of these (qp:attempt:…, qp-board:…, qs-theme, qs_did…). */
export const SITE_KEY_TEST = /^(qp|qs)[:_-]/
export const isSiteKey = (key: string): boolean => SITE_KEY_TEST.test(key)

/** The most saved data one handover carries (whiteboards can be large); beyond it the rest is left behind, never the sign-in. */
export const MAX_SAVED_BYTES = 8 * 1024 * 1024

/**
 * Where to go once handed over: a path on the site, with its query. Anything else (another site, `//host`, a backslash
 * trick, the handover pages themselves) becomes the home page.
 */
export function safePath(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2000) return '/'
  if (!value.startsWith('/') || value.startsWith('//') || /[\\\s]/.test(value)) return '/'
  if (value.startsWith('/api/move/')) return '/'
  try {
    const url = new URL(value, NEW_ORIGIN)
    if (url.origin !== NEW_ORIGIN) return '/'
    return url.pathname + url.search
  } catch {
    return '/'
  }
}

/** A value written into an inline script: no `</script>`, no HTML comment or line-separator surprises. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/** Text written into HTML. */
export const html = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** The saved keys a handover brought, kept to site keys with string values and within the size limit. */
export function savedKeys(raw: unknown): Record<string, string> {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_SAVED_BYTES * 2) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  const out: Record<string, string> = {}
  let size = 0
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!isSiteKey(key) || typeof value !== 'string' || key.length > 300) continue
    size += key.length + value.length
    if (size > MAX_SAVED_BYTES) break
    out[key] = value
  }
  return out
}

/** Headers both handover pages carry: never kept by any cache, never indexed, never tell the next site where they came from. */
export const PRIVATE_PAGE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store, private',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
}

/** A Set-Cookie line from the options @supabase/ssr hands over (both handover pages answer with a plain Response). */
export function cookieLine(name: string, value: string, options: Record<string, unknown>): string {
  const parts = [`${name}=${value}`, `Path=${String(options.path ?? '/')}`]
  if (typeof options.maxAge === 'number') parts.push(`Max-Age=${Math.floor(options.maxAge)}`)
  if (options.expires instanceof Date) parts.push(`Expires=${options.expires.toUTCString()}`)
  if (options.httpOnly) parts.push('HttpOnly')
  parts.push('Secure')
  parts.push(`SameSite=${typeof options.sameSite === 'string' ? options.sameSite : 'Lax'}`)
  return parts.join('; ')
}
