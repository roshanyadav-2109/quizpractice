/**
 * The browser's random id (localStorage "qs_did", mirrored in a cookie): the same browser is recognised again, and
 * nothing about the person is in it. Made on first use. Browser only; empty when storage is switched off.
 */
export function deviceId(): string {
  try {
    const held = localStorage.getItem('qs_did')
    if (held) return held
    const made = crypto.randomUUID()
    localStorage.setItem('qs_did', made)
    document.cookie = `qs_did=${made}; max-age=31536000; path=/; samesite=lax`
    return made
  } catch {
    return ''
  }
}
