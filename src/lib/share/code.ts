/**
 * The pieces of share tracking both the browser and the server need (see supabase/migrations/0058_share_tracking.sql).
 */

/** How a link was sent on: the phone's share sheet, a copied link, or one of the three apps. */
export const SHARE_CHANNELS = ['native', 'copy', 'whatsapp', 'telegram', 'discord'] as const
export type ShareChannel = (typeof SHARE_CHANNELS)[number]

export const SHARE_EVENT_KINDS = ['arrive', 'view', 'signin'] as const
export type ShareEventKind = (typeof SHARE_EVENT_KINDS)[number]

/** The query parameter a shared link carries its code in. */
export const SHARE_PARAM = 's'

/** Ten letters and digits: about 8 × 10^17 codes, so one cannot be guessed from another. */
export const SHARE_CODE = /^[A-Za-z0-9]{10}$/

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** A fresh code, from the browser's (or Node's) secure random numbers. */
export function makeShareCode(): string {
  const bytes = new Uint8Array(10)
  crypto.getRandomValues(bytes)
  // 248 is the largest multiple of 62 below 256; anything above is redrawn, so every letter is equally likely.
  let code = ''
  let index = 0
  while (code.length < 10) {
    if (index === bytes.length) {
      crypto.getRandomValues(bytes)
      index = 0
    }
    const byte = bytes[index++]
    if (byte < 248) code += ALPHABET[byte % 62]
  }
  return code
}

/** The address with the code added, any other query kept. */
export function withShareCode(url: string, code: string): string {
  const out = new URL(url)
  out.searchParams.set(SHARE_PARAM, code)
  return out.toString()
}

/** A path the site would record: its own, short, without a query or a fragment. */
export function cleanPath(path: string): string | null {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return null
  const bare = path.split(/[?#]/)[0]
  return bare.length >= 1 && bare.length <= 300 ? bare : null
}
