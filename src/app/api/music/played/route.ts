import { z } from 'zod'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { MAX_PLAYS, MAX_SEARCHES, PLAY_ENDINGS, PLAY_SOURCES } from '@/lib/music/listening'

/**
 * What a student listened to in the study-music player: the report its browser sends every few minutes and on leaving
 * the screen (src/lib/music/listening.ts), kept in music_plays and music_searches (migration 0070) for /admin/music.
 *
 * Light by design: one small request per report, one database call, nothing read back, and always the same empty
 * answer. Signed-out visitors are not recorded. Each copy of the app takes at most 6 reports a minute from a student (a
 * browser sends about one every 5 minutes, two together when a screen is hidden and then closed). MUSIC_TRACKING=off in
 * the server's settings stops all of it without a deploy. A report that cannot be saved is dropped: the music never
 * waits on it.
 */

const DAY = 86_400
const WINDOW_MS = 60_000
const PER_WINDOW = 6

const playSchema = z.object({
  key: z.string().regex(/^[A-Za-z0-9]{8,40}$/),
  video: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  title: z.string().max(300),
  channel: z.string().max(200),
  source: z.enum(PLAY_SOURCES),
  station: z.string().max(60).nullable(),
  query: z.string().max(200).nullable(),
  ago: z.number().int().min(0).max(DAY),
  seconds: z.number().int().min(0).max(DAY),
  ended: z.enum(PLAY_ENDINGS).nullable(),
})

const bodySchema = z.object({
  page: z.string().max(300),
  plays: z.array(playSchema).max(MAX_PLAYS),
  searches: z.array(z.object({ q: z.string().trim().min(1).max(200), ago: z.number().int().min(0).max(DAY) })).max(MAX_SEARCHES),
})

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const PRACTICE = new RegExp(`^/practice/(${UUID})$`, 'i')
const REVIEW = new RegExp(`^/result/(${UUID})/review$`, 'i')

/** The screen the music played on: its paper (or the attempt that names it) and which screen it was. */
function screen(page: string): { set: string | null; attempt: string | null; mode: 'exam' | 'learning' | 'review' | 'mistakes' | null } {
  let url: URL
  try {
    url = new URL(page, 'https://quizspacee.com')
  } catch {
    return { set: null, attempt: null, mode: null }
  }
  const practice = PRACTICE.exec(url.pathname)
  if (practice) return { set: practice[1], attempt: null, mode: url.searchParams.get('mode') === 'learning' ? 'learning' : 'exam' }
  const review = REVIEW.exec(url.pathname)
  if (review) return { set: null, attempt: review[1], mode: 'review' }
  if (url.pathname === '/mistakes/practice') return { set: null, attempt: null, mode: 'mistakes' }
  return { set: null, attempt: null, mode: null }
}

function device(userAgent: string): 'phone' | 'tablet' | 'computer' {
  if (/iPad|Tablet/i.test(userAgent)) return 'tablet'
  if (/Mobi|Android|iPhone/i.test(userAgent)) return 'phone'
  return 'computer'
}

// When each student's reports of the last minute were taken, on this copy of the app.
const taken = new Map<string, number[]>()

const DONE = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: Request) {
  if (process.env.MUSIC_TRACKING === 'off') return DONE()

  const profile = await getCurrentProfile().catch(() => null)
  if (!profile) return DONE()

  const now = Date.now()
  const recent = (taken.get(profile.id) ?? []).filter((at) => now - at < WINDOW_MS)
  if (recent.length >= PER_WINDOW) return DONE()
  taken.set(profile.id, [...recent, now])
  if (taken.size > 5_000) {
    for (const [id, times] of taken) if (times.every((at) => now - at >= WINDOW_MS)) taken.delete(id)
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return DONE()
  const { page, plays: sent, searches } = parsed.data

  // One row per play: a key sent twice keeps its last report. A play cannot have sounded for longer than it has existed.
  const plays = [...new Map(sent.map((play) => [play.key, { ...play, seconds: Math.min(play.seconds, play.ago + 60) }])).values()]
  if (plays.length === 0 && searches.length === 0) return DONE()

  const where = screen(page)
  const { error } = await createAdminClient().rpc('record_music', {
    p_user: profile.id,
    p_set: where.set,
    p_attempt: where.attempt,
    p_mode: where.mode,
    p_device: device(request.headers.get('user-agent') ?? ''),
    p_plays: plays,
    p_searches: searches,
  })
  if (error) console.error(`music not recorded — ${error.message}`)
  return DONE()
}
