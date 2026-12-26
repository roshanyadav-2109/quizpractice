'use client'

import { useEffect, useState } from 'react'

/** How often the connection is tried again while the browser says it is down. */
const AGAIN_MS = 15_000
const TIMEOUT_MS = 8_000

/** Whether the site answers at all. Any answer will do, an error included: it came over the network. */
async function siteAnswers(): Promise<boolean> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS)
  try {
    await fetch('/robots.txt', { method: 'HEAD', cache: 'no-store', signal: stop.signal })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * True only when the visitor really has no connection to the site.
 *
 * The browser's own word (navigator.onLine) is not enough: with some VPNs, network adapters and browsers it says
 * "offline" while everything works, and students were told so on every page (2026-12-26). So "offline" is believed only
 * after a request to the site has failed as well; "online" is believed at once.
 */
export function useOffline(): boolean {
  const [offline, setOffline] = useState(false)

  useEffect(() => {
    let alive = true
    let run = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const check = async () => {
      const mine = ++run
      clearTimeout(timer)
      if (navigator.onLine) {
        setOffline(false)
        return
      }
      const answers = await siteAnswers()
      if (!alive || mine !== run) return
      setOffline(!answers)
      timer = setTimeout(check, AGAIN_MS)
    }

    void check()
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    return () => {
      alive = false
      clearTimeout(timer)
      window.removeEventListener('online', check)
      window.removeEventListener('offline', check)
    }
  }, [])

  return offline
}
