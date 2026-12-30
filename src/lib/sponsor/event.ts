import { cleanPath } from '@/lib/share/code'
import { SPONSOR_PLACES, sponsorById, type SponsorPlace } from '@/lib/sponsors'

/** What is recorded of an advertiser's ad (supabase/migrations/0087_sponsor_events.sql says what each one means). */
export const SPONSOR_EVENT_KINDS = ['view', 'click', 'return', 'close'] as const
export type SponsorEventKind = (typeof SPONSOR_EVENT_KINDS)[number]

/** One event as the browser sends it. */
export interface SponsorEvent {
  kind: SponsorEventKind
  sponsor: string
  place: string
  path: string
  /** Made at a click, and sent again with the return from it. */
  visit?: string
  /** A return: how long our tab was left for, in seconds. */
  away?: number
  /** How long before the sending it happened, in milliseconds. */
  ago?: number
}

export type Screen = 'phone' | 'tablet' | 'computer'

export interface SponsorEventRow {
  kind: SponsorEventKind
  sponsor: string
  place: SponsorPlace
  path: string
  visit: string | null
  away_s: number | null
  at: string
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const MOST = 20
const number = (value: unknown, most: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(Math.round(value), 0), most) : null

/** The events of one request that are what they should be; anything else in it is left out. */
export function readSponsorEvents(body: unknown, now: number): SponsorEventRow[] {
  const list = (body as { events?: unknown } | null)?.events
  if (!Array.isArray(list)) return []
  const rows: SponsorEventRow[] = []
  for (const raw of list.slice(0, MOST) as unknown[]) {
    if (!raw || typeof raw !== 'object') continue
    const event = raw as Record<string, unknown>
    const kind = SPONSOR_EVENT_KINDS.find((known) => known === event.kind)
    const place = SPONSOR_PLACES.find((known) => known === event.place)
    const path = typeof event.path === 'string' ? cleanPath(event.path) : null
    if (!kind || !place || !path || typeof event.sponsor !== 'string' || !sponsorById(event.sponsor)) continue
    const visit = typeof event.visit === 'string' && UUID.test(event.visit) ? event.visit : null
    const away = kind === 'return' ? number(event.away, 86_400) : null
    if (kind === 'return' && (!visit || away === null)) continue
    rows.push({
      kind,
      sponsor: event.sponsor,
      place,
      path,
      visit: kind === 'click' || kind === 'return' ? visit : null,
      away_s: away,
      at: new Date(now - (number(event.ago, 60_000) ?? 0)).toISOString(),
    })
  }
  return rows
}

const BOT = /bot\b|bot\/|crawl|spider|slurp|preview|headless|python|curl|wget|lighthouse|pagespeed|facebookexternalhit/i

/** The kind of device, from the browser's own name; null for a program that is not a person's browser. */
export function screenOf(agent: string | null): Screen | null {
  if (!agent || BOT.test(agent)) return null
  if (/iPad|Tablet|PlayBook|Silk/i.test(agent) || (/Android/i.test(agent) && !/Mobile/i.test(agent))) return 'tablet'
  return /Mobi|iPhone|iPod|Android/i.test(agent) ? 'phone' : 'computer'
}
