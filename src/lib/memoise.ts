import { contentVersion } from '@/lib/content-version'

/**
 * Memoises a loader for a fixed period.
 *
 * The taxonomy — programmes, levels, subjects, exam types — changes when an admin edits it and at no other time, but `force-dynamic`
 * was re-fetching all of it on every request, which is several hundred milliseconds of round trip before a page can start rendering.
 * Holding it briefly in process removes that from the critical path.
 *
 * In-process on purpose. It resets on deploy, is per-instance, and never touches a shared store, so it cannot serve one visitor's data
 * to another. It is also dropped the moment anyone changes public content (see content-version.ts), in whichever copy of the app.
 */
export function memoise<T>(load: () => Promise<T>, ttlMs: number, version: (now: number) => string = contentVersion): () => Promise<T> {
  let value: Promise<T> | null = null
  let expires = 0
  let loadedUnder = version(Date.now())

  return () => {
    const now = Date.now()
    const current = version(now)
    if (current !== loadedUnder) {
      loadedUnder = current
      value = null
    }
    if (!value || now > expires) {
      expires = now + ttlMs
      // Store the promise, not the result: concurrent callers during a cold window should share one request rather than each firing their own.
      value = load().catch((error) => {
        // A failure must not be cached, or one blip persists for the whole TTL.
        value = null
        expires = 0
        throw error
      })
    }
    return value
  }
}
