/**
 * Where a new account came from: the first visit, kept in the browser until the account is made.
 *
 * The browser keeps one small cookie (qs_src) for 30 days: when the first visit was, the page it landed on, how it came
 * (the linking site's own utm_source tag when the address has one, else its referring site, both worked out below), and
 * the first explicit source: a tag the site's owner put on a link (…?ref=whatsapp) or a student's shared link
 * (…?s=<code>, share tracking). When the account is made, the sign-in step reads the cookie once and keeps the answer
 * (src/lib/source/record.ts, signup_sources).
 *
 * The rules: an explicit source beats how the first visit came; between explicit sources the first wins; anything older
 * than 30 days is forgotten. Times are the browser's own clock, used only to order and expire its own visits.
 *
 * utm_source matters because some apps send no referrer at all but tag their links instead: ChatGPT's links carry
 * ?utm_source=chatgpt.com. It stays on the address (Google Analytics reads it there); only ?ref= comes off.
 *
 * Shared by the browser and the server, so nothing here touches either.
 */

export const SOURCE_COOKIE = 'qs_src'
export const REF_PARAM = 'ref'
export const UTM_PARAM = 'utm_source'
export const SOURCE_DAYS = 30
const SOURCE_MS = SOURCE_DAYS * 86_400_000

/** A tag as the owner wrote it, cleaned: letters, digits, - and _, at most 50. */
export const REF_MAX = 50
const NOT_TAG = /[^A-Za-z0-9_-]/g
const SHARE = /^[A-Za-z0-9]{10}$/

export interface Explicit {
  /** A tag on the link, or a student's shared link. */
  k: 'ref' | 'share'
  v: string
  t: number
}

export interface Touch {
  v: 1
  /** The first visit, and the page it landed on. */
  t: number
  l: string
  /** How the first visit came: its utm_source, else the referring site's name, else "no referrer". */
  a: string
  e: Explicit | null
}

/** The tag in ?ref=, cleaned, or null when nothing is left of it. */
export function cleanRef(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const tag = raw.replace(NOT_TAG, '').slice(0, REF_MAX)
  return tag ? tag : null
}

/** A page as kept: its own path, no query or fragment, at most 200 characters. */
export function cleanLanding(path: string): string {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return '/'
  return path.split(/[?#]/)[0].slice(0, 200) || '/'
}

/** Apps that open links in the browser name themselves as android-app://<package>. */
const APPS: Record<string, string> = {
  'com.google.android.gm': 'gmail',
  'com.whatsapp': 'whatsapp',
  'com.whatsapp.w4b': 'whatsapp',
  'org.telegram.messenger': 'telegram',
  'org.telegram.plus': 'telegram',
  'com.google.android.youtube': 'youtube',
  'com.instagram.android': 'instagram',
  'com.facebook.katana': 'facebook',
  'com.linkedin.android': 'linkedin',
  'com.google.android.googlequicksearchbox': 'google',
  'com.google.android.apps.messaging': 'sms',
  'com.discord': 'discord',
  'com.twitter.android': 'x',
}

/** Referring sites by name. The first that matches wins: Gmail and Gemini before Google. */
const SITES: [RegExp, string][] = [
  [/^mail\.google\.com$/, 'gmail'],
  [/^gemini\.google\.com$/, 'gemini'],
  [/^(.+\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/, 'google'],
  [/^(www\.|m\.|music\.)?youtube\.com$|^youtu\.be$/, 'youtube'],
  [/^(.+\.)?instagram\.com$/, 'instagram'],
  [/^(.+\.)?(facebook\.com|fb\.com|fb\.me)$/, 'facebook'],
  [/^(.+\.)?(whatsapp\.com|wa\.me)$/, 'whatsapp'],
  [/^(.+\.)?(t\.me|telegram\.org|telegram\.me)$/, 'telegram'],
  [/^(.+\.)?(twitter\.com|x\.com|t\.co)$/, 'x'],
  [/^(.+\.)?(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/^(.+\.)?reddit\.com$/, 'reddit'],
  [/^(.+\.)?(discord\.com|discordapp\.com)$/, 'discord'],
  [/^(.+\.)?bing\.com$/, 'bing'],
  [/^(.+\.)?duckduckgo\.com$/, 'duckduckgo'],
  [/^(.+\.)?yahoo\.com$/, 'yahoo'],
  [/^(.+\.)?(chatgpt\.com|openai\.com)$/, 'chatgpt'],
  [/^(.+\.)?perplexity\.ai$/, 'perplexity'],
  [/^(.+\.)?quizspacee\.com$|^quizspace\.unknowniitians\.com$/, 'quizspace'],
  [/^(.+\.)?unknowniitians\.(com|in)$/, 'unknowniitians.com'],
  [/^(.+\.)?iitmbsdegree\.in$/, 'iitmbsdegree.in'],
  [/^(.+\.)?iitm\.ac\.in$/, 'iitm.ac.in'],
]

/**
 * The referring site's name: a known one (google, youtube, whatsapp…), else its address without "www.", or
 * "no referrer" when there is none (typed, a bookmark, or an app that does not say). The site's own addresses count
 * as none: moving between its pages is not a source.
 */
export function classifyReferrer(referrer: string | null | undefined, ownHosts: readonly string[]): string {
  if (!referrer) return 'no referrer'
  const app = /^android-app:\/\/([A-Za-z0-9._]+)/.exec(referrer)
  if (app) return APPS[app[1]] ?? `app:${app[1].slice(0, 50)}`
  let host: string
  try {
    host = new URL(referrer).hostname.toLowerCase()
  } catch {
    return 'no referrer'
  }
  if (!host || ownHosts.includes(host)) return 'no referrer'
  for (const [pattern, name] of SITES) if (pattern.test(host)) return name
  return host.replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '').slice(0, 60) || 'no referrer'
}

/**
 * A linking site's own tag (?utm_source=…), named the way its referrer would be: "chatgpt.com" is chatgpt,
 * "www.youtube.com" is youtube; anything else is kept as written, lower case, cleaned to letters, digits, ".", "-" and
 * "_" (at most 60). Null when nothing is left of it.
 */
export function cleanUtm(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 60)
  if (!value) return null
  for (const [pattern, name] of SITES) if (pattern.test(value)) return name
  return value.replace(/^www\./, '') || null
}

export interface Visit {
  now: number
  path: string
  /** The page load's referrer, given on the first page of a load only (later pages of the same load have none of their own). */
  referrer: string | null
  /** The address's ?utm_source=, given on the first page of a load only, like the referrer. */
  utm: string | null
  ref: string | null
  share: string | null
}

/**
 * The record after one more visit, and whether it changed. A first visit (or one after 30 days) starts it, and how it
 * came is its utm_source if it has one, else its referrer; the first explicit source in 30 days is kept; a tag beats a
 * share in the same address (the owner's own link).
 */
export function noteVisit(previous: Touch | null, visit: Visit, ownHosts: readonly string[]): { touch: Touch; changed: boolean } {
  let touch = previous && visit.now - previous.t <= SOURCE_MS ? { ...previous } : null
  let changed = false
  if (!touch) {
    const came = cleanUtm(visit.utm) ?? classifyReferrer(visit.referrer, ownHosts)
    touch = { v: 1, t: visit.now, l: cleanLanding(visit.path), a: came, e: null }
    changed = true
  }
  if (touch.e && visit.now - touch.e.t > SOURCE_MS) {
    touch.e = null
    changed = true
  }
  if (!touch.e) {
    const tag = cleanRef(visit.ref)
    const share = visit.share && SHARE.test(visit.share) ? visit.share : null
    if (tag) touch.e = { k: 'ref', v: tag, t: visit.now }
    else if (share) touch.e = { k: 'share', v: share, t: visit.now }
    if (touch.e) changed = true
  }
  return { touch, changed }
}

/** The cookie's text: the record as JSON, in URL-safe base64. */
export function encodeTouch(touch: Touch): string {
  const bytes = new TextEncoder().encode(JSON.stringify(touch))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** The record back from the cookie's text, or null for anything that is not one exactly. */
export function decodeTouch(text: string | null | undefined): Touch | null {
  if (typeof text !== 'string' || !text || text.length > 2000) return null
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
    const raw = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)))) as Partial<Touch>
    if (raw.v !== 1 || typeof raw.t !== 'number' || !Number.isFinite(raw.t) || typeof raw.l !== 'string' || typeof raw.a !== 'string') return null
    let e: Explicit | null = null
    if (raw.e) {
      const { k, v, t } = raw.e as Partial<Explicit>
      const value = k === 'ref' ? cleanRef(v) : k === 'share' && typeof v === 'string' && SHARE.test(v) ? v : null
      if (!value || typeof t !== 'number' || !Number.isFinite(t)) return null
      e = { k: k as Explicit['k'], v: value, t }
    }
    return { v: 1, t: raw.t, l: cleanLanding(raw.l), a: raw.a.replace(/[^A-Za-z0-9.:_ -]/g, '').slice(0, 60) || 'no referrer', e }
  } catch {
    return null
  }
}

/** What a new account is credited with, from the record: the explicit source if there is one, else the first visit's. */
export function creditFor(touch: Touch): { kind: 'ref' | 'share' | 'auto'; value: string; landing: string; firstVisit: number; touched: number } {
  if (touch.e) return { kind: touch.e.k, value: touch.e.v, landing: touch.l, firstVisit: touch.t, touched: touch.e.t }
  return { kind: 'auto', value: touch.a, landing: touch.l, firstVisit: touch.t, touched: touch.t }
}
