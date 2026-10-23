import 'server-only'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { youtubeApiKey } from '@/lib/env'
import { normalise, type Track } from '@/lib/music/search'

/**
 * YouTube's own search, for a song the catalogue does not have. A live search costs 100 of the day's 10,000 quota points
 * (reading a channel costs 1 point for 50 songs), so it is asked only when the catalogue finds little, at most
 * LIVE_PER_DAY times a day across the site, once per query in a month, and a few times an hour per visitor. Every song it
 * finds is kept (live-songs.json beside the catalogue) and added to the search, so the next student finds it without
 * any request. The quota left over is the teachers' video-link checks' and the catalogue build's.
 *
 * The two server processes share the counts through a file in the shared folder (MUSIC_LIVE_DIR, else
 * /srv/quizspace/shared on the server, else the temp folder when run locally).
 */

/** Live searches a day, site-wide: 80 x 100 points, leaving 2,000 of the 10,000 for everything else. */
export const LIVE_PER_DAY = 80
/** Live searches an hour for one visitor, so no one person spends the day's searches. */
const PER_VISITOR_HOUR = 6
/** A query asked live is not asked again for this many days; its songs are in the search by then. */
const ASK_AGAIN_DAYS = 30

const dir = (() => {
  const chosen = process.env.MUSIC_LIVE_DIR || (existsSync('/srv/quizspace/shared') ? '/srv/quizspace/shared' : join(tmpdir(), 'quizspace-music'))
  try {
    mkdirSync(chosen, { recursive: true })
  } catch {
    // Unwritable: the reads below fail softly and no live search is made.
  }
  return chosen
})()
const SONGS = join(dir, 'live-songs.json')
const STATE = join(dir, 'live-state.json')

interface State {
  /** The quota day (YouTube's resets at midnight Pacific time). */
  day: string
  used: number
  /** Normalised query -> the day it was asked. */
  asked: Record<string, string>
}

const quotaDay = () => new Date(Date.now() - 8 * 3600_000).toISOString().slice(0, 10)

function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

function writeJson(path: string, value: unknown) {
  try {
    writeFileSync(`${path}.tmp`, JSON.stringify(value))
    renameSync(`${path}.tmp`, path)
  } catch (error) {
    console.error('music live: could not save', path, String(error).slice(0, 120))
  }
}

/** The songs found by live searches so far, to add to the catalogue when the search starts. */
export function liveSongs(): Track[] {
  return readJson<Track[]>(SONGS, [])
}

const visitors = new Map<string, number[]>()

/** Whether this query may be asked live now: the day's searches, the visitor's hour and the month's repeats allowing. */
function mayAsk(key: string, visitor: string): boolean {
  if (!youtubeApiKey()) return false
  const state = readJson<State>(STATE, { day: quotaDay(), used: 0, asked: {} })
  if (state.day === quotaDay() && state.used >= LIVE_PER_DAY) return false
  const last = state.asked[key]
  if (last && Date.now() - new Date(last).getTime() < ASK_AGAIN_DAYS * 86_400_000) return false
  const hour = (visitors.get(visitor) ?? []).filter((at) => Date.now() - at < 3600_000)
  if (hour.length >= PER_VISITOR_HOUR) return false
  hour.push(Date.now())
  visitors.set(visitor, hour)
  if (visitors.size > 5000) visitors.delete(visitors.keys().next().value!)
  return true
}

function count(key: string) {
  const today = quotaDay()
  const state = readJson<State>(STATE, { day: today, used: 0, asked: {} })
  if (state.day !== today) {
    state.day = today
    state.used = 0
  }
  state.used++
  state.asked[key] = new Date().toISOString().slice(0, 10)
  // Forget queries older than the repeat window, so the file stays small.
  for (const [query, day] of Object.entries(state.asked)) if (Date.now() - new Date(day).getTime() > ASK_AGAIN_DAYS * 86_400_000) delete state.asked[query]
  writeJson(STATE, state)
  return state.used
}

/** "PT3M42S" in seconds. */
function seconds(iso: string): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso)
  return m ? (+(m[1] ?? 0) * 86400 + +(m[2] ?? 0) * 3600 + +(m[3] ?? 0) * 60 + +(m[4] ?? 0)) : 0
}

const decode = (text: string) =>
  text.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')

interface SearchItem { id: { videoId?: string } }
interface VideoItem {
  id: string
  snippet: { title: string; channelTitle: string; publishedAt: string; description: string; categoryId?: string }
  contentDetails: { duration: string }
  statistics?: { viewCount?: string }
  status?: { embeddable?: boolean; privacyStatus?: string }
}

/**
 * Asks YouTube for `query` when allowed, keeps what it finds and returns the new songs (none when not allowed, nothing
 * found, or YouTube refused). Only music that other sites may embed, one to twenty minutes long, is kept.
 */
export async function searchLive(query: string, visitor: string, known: (id: string) => boolean): Promise<Track[]> {
  const key = normalise(query)
  if (!key || !mayAsk(key, visitor)) return []
  const apiKey = youtubeApiKey()!
  const used = count(key)
  try {
    const search = new URL('https://www.googleapis.com/youtube/v3/search')
    for (const [name, value] of Object.entries({ part: 'id', type: 'video', videoCategoryId: '10', videoEmbeddable: 'true', maxResults: '25', regionCode: 'IN', q: query, key: apiKey }))
      search.searchParams.set(name, value)
    const found = (await (await fetch(search, { signal: AbortSignal.timeout(8000) })).json()) as { items?: SearchItem[]; error?: { message: string } }
    if (found.error) throw new Error(found.error.message)
    const ids = (found.items ?? []).map((item) => item.id.videoId).filter((id): id is string => Boolean(id) && !known(id!))
    if (ids.length === 0) {
      console.log(`music live: "${query}" found nothing new (${used}/${LIVE_PER_DAY} today)`)
      return []
    }
    const details = new URL('https://www.googleapis.com/youtube/v3/videos')
    for (const [name, value] of Object.entries({ part: 'snippet,contentDetails,statistics,status', id: ids.join(','), key: apiKey })) details.searchParams.set(name, value)
    const videos = (await (await fetch(details, { signal: AbortSignal.timeout(8000) })).json()) as { items?: VideoItem[] }
    const tracks: Track[] = (videos.items ?? [])
      .filter((video) => video.status?.embeddable !== false && video.status?.privacyStatus !== 'private')
      .map((video) => ({
        i: video.id,
        t: decode(video.snippet.title),
        a: video.snippet.channelTitle,
        g: video.snippet.channelTitle,
        p: video.snippet.publishedAt.slice(0, 10),
        d: seconds(video.contentDetails.duration),
        v: Number(video.statistics?.viewCount ?? 0),
        x: decode(video.snippet.description).replace(/\s+/g, ' ').slice(0, 160),
      }))
      .filter((track) => track.d >= 60 && track.d <= 1200)
    if (tracks.length > 0) {
      const kept = liveSongs()
      const have = new Set(kept.map((track) => track.i))
      writeJson(SONGS, [...kept, ...tracks.filter((track) => !have.has(track.i))])
    }
    console.log(`music live: "${query}" added ${tracks.length} songs (${used}/${LIVE_PER_DAY} today)`)
    return tracks
  } catch (error) {
    console.error(`music live: "${query}" failed (${used}/${LIVE_PER_DAY} today):`, String(error).slice(0, 160))
    return []
  }
}
