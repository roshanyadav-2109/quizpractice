'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useViewer } from '@/components/site/Viewer'
import { deviceId } from '@/lib/device-id'
import { SHARE_CODE, SHARE_PARAM, type ShareEventKind } from '@/lib/share/code'

/** The shared link this browser last arrived through: its code, and when. */
const HELD = 'qs_share'
/** The code and account a sign-in was last reported for, so it is reported once. */
const SIGNED = 'qs_share_signin'
/** Pages already reported in this browser session, so going back and forth is one view each. */
const SEEN = 'qs_share_seen'
/** How long after arriving the pages someone opens still count for the link. */
const WINDOW_MS = 30 * 24 * 60 * 60_000
/** Pages whose views are not the visitor's own reading: staff tools. */
const NOT_COUNTED = /^\/(admin|teach|api)(\/|$)/

interface Held {
  code: string
  at: number
}

function readHeld(): Held | null {
  try {
    const held = JSON.parse(localStorage.getItem(HELD) ?? 'null') as Held | null
    if (!held || !SHARE_CODE.test(held.code) || Date.now() - held.at > WINDOW_MS) return null
    return held
  } catch {
    return null
  }
}

/** Sent without holding the page up, and still sent when the page is being left. */
export function sendShare(body: Record<string, unknown>) {
  const json = JSON.stringify(body)
  try {
    if (navigator.sendBeacon?.('/api/share', new Blob([json], { type: 'application/json' }))) return
  } catch {
    // Falls through to fetch.
  }
  void fetch('/api/share', { method: 'POST', body: json, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(
    () => undefined,
  )
}

function event(kind: ShareEventKind, code: string, path: string) {
  sendShare({ type: 'event', kind, code, path, device: deviceId() })
}

/**
 * The visitor's half of share tracking (see /api/share). Someone who opens a shared link (…?s=<code>) is noted as
 * having arrived through it, and the code comes off the address so it is not passed on again by accident. For the next
 * 30 days the pages they open count for that link, once each per visit, and so does their signing in, which also puts
 * their account on what they did before. Nothing is shown.
 */
export function ShareTracker() {
  const pathname = usePathname()
  const { status, profile } = useViewer()

  // Arriving through a link, or opening a page afterwards.
  useEffect(() => {
    const path = window.location.pathname
    const params = new URLSearchParams(window.location.search)
    const fresh = params.get(SHARE_PARAM)

    if (fresh && SHARE_CODE.test(fresh)) {
      try {
        localStorage.setItem(HELD, JSON.stringify({ code: fresh, at: Date.now() }))
        sessionStorage.setItem(SEEN, JSON.stringify([path]))
      } catch {
        // Storage off: the arrival is still counted, the pages after it are not.
      }
      event('arrive', fresh, path)
      params.delete(SHARE_PARAM)
      const query = params.toString()
      window.history.replaceState(window.history.state, '', `${path}${query ? `?${query}` : ''}${window.location.hash}`)
      return
    }

    const held = readHeld()
    if (!held || NOT_COUNTED.test(path)) return
    try {
      const seen = JSON.parse(sessionStorage.getItem(SEEN) ?? '[]') as string[]
      if (seen.includes(path)) return
      sessionStorage.setItem(SEEN, JSON.stringify([...seen, path].slice(-200)))
    } catch {
      // Storage off: counted every time rather than not at all.
    }
    event('view', held.code, path)
  }, [pathname])

  // Signing in after arriving through a link.
  useEffect(() => {
    if (status !== 'signed-in' || !profile) return
    const held = readHeld()
    if (!held) return
    const mark = `${held.code}:${profile.email ?? profile.name}`
    try {
      if (localStorage.getItem(SIGNED) === mark) return
      localStorage.setItem(SIGNED, mark)
    } catch {
      // Storage off: reported on every page instead; the server keeps them all.
    }
    event('signin', held.code, window.location.pathname)
  }, [status, profile])

  return null
}
