import { deviceId } from '@/lib/device-id'
import type { SponsorEvent, SponsorEventKind } from './event'

/**
 * The browser's half of the ad record (/api/seen). Views and closes wait two seconds, so a page with several ads sends
 * one request; a click is sent at once, before the advertiser's page opens. Nothing here ever holds a page up, and a
 * failure is silent.
 */

type Noted = Omit<SponsorEvent, 'ago' | 'path'> & { path: string; then: number }

const WAIT_MS = 2_000
/** A click opens a new tab, which hides ours almost at once. Hidden later than this, it was hidden by something else. */
const LEFT_WITHIN_MS = 4_000

let waiting: Noted[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let listening = false
/** The click whose return is being waited for. */
let left: { event: Noted; hidden: boolean } | null = null
/** Pages an ad has been counted on since the site was opened in this tab. */
const viewed = new Set<string>()

function send() {
  if (timer) clearTimeout(timer)
  timer = null
  if (waiting.length === 0) return
  const now = Date.now()
  const events = waiting.map(({ then, ...event }): SponsorEvent => ({ ...event, ago: Math.max(0, now - then) }))
  waiting = []
  const json = JSON.stringify({ device: deviceId(), events })
  try {
    if (navigator.sendBeacon?.('/api/seen', new Blob([json], { type: 'application/json' }))) return
  } catch {
    // Falls through to fetch.
  }
  void fetch('/api/seen', { method: 'POST', body: json, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(
    () => undefined,
  )
}

function onVisibility() {
  if (document.visibilityState === 'hidden') {
    if (left && !left.hidden) {
      if (Date.now() - left.event.then <= LEFT_WITHIN_MS) left.hidden = true
      else left = null
    }
    send()
    return
  }
  if (!left?.hidden) return
  const { event } = left
  left = null
  waiting.push({ ...event, kind: 'return', away: Math.round((Date.now() - event.then) / 1000), then: Date.now() })
  send()
}

function listen() {
  if (listening) return
  listening = true
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', send)
}

function note(kind: SponsorEventKind, sponsor: string, place: string, visit?: string): Noted {
  listen()
  const event: Noted = { kind, sponsor, place, path: window.location.pathname, then: Date.now(), ...(visit ? { visit } : {}) }
  waiting.push(event)
  return event
}

function soon() {
  timer ??= setTimeout(send, WAIT_MS)
}

/** The ad was on the screen long enough to be read. Once for each page. */
export function noteView(sponsor: string, place: string) {
  const key = `${sponsor}|${place}|${window.location.pathname}`
  if (viewed.has(key)) return
  viewed.add(key)
  note('view', sponsor, place)
  soon()
}

export function noteClose(sponsor: string, place: string) {
  note('close', sponsor, place)
  soon()
}

export function noteClick(sponsor: string, place: string) {
  // A double press is one click.
  if (left && left.event.sponsor === sponsor && Date.now() - left.event.then < 1_500) return
  let visit: string | undefined
  try {
    visit = crypto.randomUUID()
  } catch {
    // Too old a browser: the click counts, its return cannot be told.
  }
  const event = note('click', sponsor, place, visit)
  left = visit ? { event, hidden: false } : null
  send()
}
