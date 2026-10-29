'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useViewer } from '@/components/site/Viewer'
import { deviceId } from '@/lib/device-id'
import { SHARE_CODE, SHARE_PARAM, type ShareEventKind } from '@/lib/share/code'
import { REF_PARAM, SOURCE_COOKIE, SOURCE_DAYS, UTM_PARAM, decodeTouch, encodeTouch, noteVisit } from '@/lib/source/touch'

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

/** Accounts this browser has handed its record over for (keyed by email), so it is asked once each. */
const CLAIMED = 'qs_src_claimed:'
/** The server's answers that settle it for an account; anything else (an error, offline) is asked again next page. */
const SETTLED = new Set(['saved', 'exists', 'after_signup', 'before_tracking', 'not_new'])

/** Hands this browser's record to the server for the signed-in account (src/app/api/signup-source/route.ts). */
function claimSource(email: string) {
  const key = `${CLAIMED}${email}`
  try {
    if (localStorage.getItem(key)) return
  } catch {
    // Storage off: asked on each page; the server answers "exists" after the first.
  }
  void fetch('/api/signup-source', {
    method: 'POST',
    body: JSON.stringify({ now: Date.now() }),
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
  })
    .then((response) => (response.ok ? (response.json() as Promise<{ answer?: string }>) : null))
    .then((body) => {
      if (body?.answer && SETTLED.has(body.answer)) localStorage.setItem(key, body.answer)
    })
    .catch(() => undefined)
}

/** The site's own addresses: coming from one of them is moving between its pages, not a source. */
const OWN_HOSTS = ['quizspacee.com', 'www.quizspacee.com', 'quizspace.unknowniitians.com']
/**
 * The page load's referrer and utm_source belong to its first page only: later pages of the same load came from this
 * site. Taken once, by the first noteSource.
 */
let firstOfLoad = true

/**
 * This visit in the browser's record of where its visitor came from (src/lib/source/touch.ts), read when an account is
 * made (src/lib/source/record.ts). Kept in a cookie for 30 days; nothing is sent anywhere.
 */
function noteSource(params: URLSearchParams, path: string) {
  try {
    const held = document.cookie.split('; ').find((cookie) => cookie.startsWith(`${SOURCE_COOKIE}=`))
    const previous = decodeTouch(held ? held.slice(SOURCE_COOKIE.length + 1) : null)
    const first = firstOfLoad
    firstOfLoad = false
    const { touch, changed } = noteVisit(
      previous,
      {
        now: Date.now(),
        path,
        referrer: first ? document.referrer : null,
        utm: first ? params.get(UTM_PARAM) : null,
        ref: params.get(REF_PARAM),
        share: params.get(SHARE_PARAM),
      },
      [...OWN_HOSTS, window.location.hostname],
    )
    if (changed) {
      document.cookie = `${SOURCE_COOKIE}=${encodeTouch(touch)}; max-age=${SOURCE_DAYS * 86_400}; path=/; samesite=lax; secure`
    }
  } catch {
    // Cookies off: the account is recorded as "not recorded", or from share tracking.
  }
}

/**
 * The visitor's half of share tracking (see /api/share). Someone who opens a shared link (…?s=<code>) is noted as
 * having arrived through it, and the code comes off the address so it is not passed on again by accident. For the next
 * 30 days the pages they open count for that link, once each per visit, and so does their signing in, which also puts
 * their account on what they did before. Nothing is shown.
 *
 * Every visit is also noted in the browser's record of where its visitor came from (noteSource), with the owner's tag
 * (?ref=…) when the address has one; the tag then comes off the address the same way.
 */
export function ShareTracker() {
  const pathname = usePathname()
  const { status, profile } = useViewer()

  // Arriving through a link, or opening a page afterwards.
  useEffect(() => {
    const path = window.location.pathname
    const params = new URLSearchParams(window.location.search)
    // Where this visitor came from, noted before the tag and the code come off the address.
    noteSource(params, path)
    // The owner's tag (?ref=…) comes off once noted, like a share code, so a copied address does not pass it on.
    const tagged = params.has(REF_PARAM)
    if (tagged) params.delete(REF_PARAM)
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
    if (tagged) {
      const query = params.toString()
      window.history.replaceState(window.history.state, '', `${path}${query ? `?${query}` : ''}${window.location.hash}`)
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

  // Signed in: where this account came from, if it is new, from this browser's record. Once per account here.
  useEffect(() => {
    if (status === 'signed-in' && profile?.email) claimSource(profile.email)
  }, [status, profile])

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
