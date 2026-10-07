/**
 * Builds the song catalogue the focus-music search runs on (src/lib/music/catalogue.json).
 *
 *   npx tsx scripts/music/build-catalogue.mts
 *
 * Reads YOUTUBE_API_KEY from .env.local. It spends YouTube's quota only on the cheap requests (1 point per page of
 * up to 50 videos: a channel's uploads, the most-popular music chart, video details), never on live search (100
 * points each), so a full build is about 300 of the 10,000 points a day.
 *
 * What goes in: official music uploads that their owner lets other sites embed, from the channels listed below and
 * from India's most-popular music chart. What is kept: title, channel, video id, length, publish date, views and
 * the first words of the description (so a singer named only in the description can still be found). Nothing else.
 * YouTube's rules ask that stored data be refreshed within 30 days: `builtAt` says when this was fetched, and the
 * file is rebuilt by running this script again.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const OUT = fileURLToPath(new URL('../../src/lib/music/catalogue.json', import.meta.url))
const env = Object.fromEntries(
  readFileSync(fileURLToPath(new URL('../../.env.local', import.meta.url)), 'utf8')
    .split('\n')
    .filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()]),
)
const KEY = env.YOUTUBE_API_KEY
if (!KEY) throw new Error('YOUTUBE_API_KEY is not in .env.local')

interface Source {
  /** Shown as the tag of its tracks. */
  tag: string
  channel: string
  /** How many pages of 50 uploads to read, newest first. */
  pages: number
  /** Lo-fi and study channels: long mixes are welcome. */
  long?: boolean
}

// The channels are in scripts/music/channels.json (found with scripts/music/find-channels.mts, checked by name and audience).
const SOURCES: Source[] = JSON.parse(readFileSync(fileURLToPath(new URL('./channels.json', import.meta.url)), 'utf8'))

let points = 0
async function api<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = `https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key: KEY })}`
  const res = await fetch(url)
  points++
  if (!res.ok) throw new Error(`${path} failed: ${res.status} ${(await res.text()).slice(0, 200)}`)
  return (await res.json()) as T
}

interface Video {
  id: string
  snippet: { title: string; channelTitle: string; publishedAt: string; categoryId: string; description?: string; liveBroadcastContent?: string }
  contentDetails: { duration: string }
  statistics?: { viewCount?: string }
  status: { embeddable: boolean; privacyStatus: string }
}

function seconds(iso: string): number {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso)
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0
}

/** Cuts text to a length in whole characters (never in the middle of an emoji) and drops any lone half of a pair. */
function clean(text: string, max: number): string {
  return Array.from(text)
    .slice(0, max)
    .join('')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
}

const NOT_A_SONG = /\b(shorts?|teaser|trailer|promo|making of|behind the scenes|bts|interview|reaction|ringtone|whatsapp status|full album|jukebox|audio jukebox|live stream|podcast|episode|announcement|countdown|lyrical teaser|dialogue)\b/i

async function videosOf(ids: string[]): Promise<Video[]> {
  const out: Video[] = []
  for (let i = 0; i < ids.length; i += 50) {
    const page = await api<{ items: Video[] }>('videos', { part: 'snippet,contentDetails,statistics,status', id: ids.slice(i, i + 50).join(',') })
    out.push(...page.items)
  }
  return out
}

interface Track {
  /** Video id. */
  i: string
  /** Title. */
  t: string
  /** Channel it is on. */
  a: string
  /** Tag: the artist or label it was found under. */
  g: string
  /** Published, yyyy-mm-dd. */
  p: string
  /** Seconds. */
  d: number
  /** Views. */
  v: number
  /** First words of the description. */
  x: string
}

const found = new Map<string, Track>()

// --only=Shubh,Badshah: fetch just those sources and keep everything else already in the catalogue (a few points,
// not a full rebuild).
const ONLY = process.argv.find((arg) => arg.startsWith('--only='))?.slice('--only='.length).split(',').map((tag) => tag.trim())
const existing = ONLY ? (JSON.parse(readFileSync(OUT, 'utf8')) as { tracks: Track[] }).tracks : []
if (ONLY) for (const track of existing) if (!ONLY.includes(track.g)) found.set(track.i, track)
function keep(video: Video, tag: string, long: boolean) {
  const length = seconds(video.contentDetails.duration)
  const { snippet } = video
  if (!video.status.embeddable || video.status.privacyStatus !== 'public') return
  if (snippet.liveBroadcastContent && snippet.liveBroadcastContent !== 'none') return
  if (NOT_A_SONG.test(snippet.title)) return
  if (!['10', '24'].includes(snippet.categoryId)) return
  if (long ? length < 600 || length > 4 * 3600 : length < 100 || length > 660) return
  const track: Track = {
    i: video.id,
    t: clean(snippet.title, 140),
    a: clean(snippet.channelTitle, 80),
    g: tag,
    p: snippet.publishedAt.slice(0, 10),
    d: length,
    v: Number(video.statistics?.viewCount ?? 0),
    x: clean((snippet.description ?? '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim(), 180),
  }
  const before = found.get(video.id)
  if (!before || before.g === 'Chart') found.set(video.id, track)
}

// 1. India's most-popular music right now.
let token: string | undefined
for (let page = 0; page < (ONLY ? 0 : 4); page++) {
  const chart = await api<{ items: Video[]; nextPageToken?: string }>('videos', {
    part: 'snippet,contentDetails,statistics,status',
    chart: 'mostPopular',
    videoCategoryId: '10',
    regionCode: 'IN',
    maxResults: '50',
    ...(token ? { pageToken: token } : {}),
  })
  chart.items.forEach((video) => keep(video, 'Chart', false))
  token = chart.nextPageToken
  if (!token) break
}
console.log('chart:', found.size, 'songs so far')

// 2. Each channel's newest uploads.
for (const source of SOURCES.filter((entry) => !ONLY || ONLY.includes(entry.tag))) {
  const ids: string[] = []
  const before = found.size
  try {
    let next: string | undefined
    for (let page = 0; page < source.pages; page++) {
      const list = await api<{ items: { contentDetails: { videoId: string } }[]; nextPageToken?: string }>('playlistItems', {
        part: 'contentDetails',
        playlistId: 'UU' + source.channel.slice(2),
        maxResults: '50',
        ...(next ? { pageToken: next } : {}),
      })
      ids.push(...list.items.map((item) => item.contentDetails.videoId))
      next = list.nextPageToken
      if (!next) break
    }
    for (const video of await videosOf(ids)) keep(video, source.tag, Boolean(source.long))
    console.log(source.tag.padEnd(20), 'read', String(ids.length).padStart(4), 'uploads, kept', found.size - before)
  } catch (error) {
    // A failed source (quota out, channel gone) keeps what the catalogue already had for it.
    for (const track of existing) if (track.g === source.tag && !found.has(track.i)) found.set(track.i, track)
    console.log(source.tag.padEnd(20), 'FAILED, kept the old songs:', String(error).slice(0, 90))
    if (String(error).includes('quota')) break
  }
}

const tracks = [...found.values()].sort((a, b) => b.v - a.v)
const byTag: Record<string, number> = {}
for (const track of tracks) byTag[track.g] = (byTag[track.g] ?? 0) + 1
const catalogue = { builtAt: new Date().toISOString(), count: tracks.length, tags: byTag, tracks }
writeFileSync(OUT, JSON.stringify(catalogue))
console.log(`\n${tracks.length} songs written to src/lib/music/catalogue.json (${(JSON.stringify(catalogue).length / 1048576).toFixed(2)} MB)`)
console.log('from this year (2026):', tracks.filter((track) => track.p >= '2026-01-01').length)
console.log('YouTube quota spent by this build: about', points, 'points of 10,000')
