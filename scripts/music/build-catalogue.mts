/**
 * Builds the song catalogue the focus-music search runs on (src/lib/music/catalogue.json).
 *
 *   npx tsx scripts/music/build-catalogue.mts                 read what needs reading, within the budget
 *   npx tsx scripts/music/build-catalogue.mts --budget=3000   spend at most about 3,000 points
 *   npx tsx scripts/music/build-catalogue.mts --only=Shubh    just these sources (by tag), whatever their state
 *   npx tsx scripts/music/build-catalogue.mts --all           every source again
 *   npx tsx scripts/music/build-catalogue.mts --popular       also add the songs the charts say people play most
 *   npx tsx scripts/music/build-catalogue.mts --only=Popular  just those
 *
 * Reads YOUTUBE_API_KEY from .env.local. It spends YouTube's quota only on the cheap requests (1 point per page of
 * up to 50 videos: a channel's uploads, its most-watched uploads, the most-popular music charts, video details), never
 * on live search (100 points each): about 2 points per 50 songs. The key is the site's too (1 point each time a teacher
 * pastes a video link, which falls back to a lesser check when none are left), so a run stops at its budget (9,900
 * points unless told: the owner's choice is to keep 100 of the day's 10,000 for those checks).
 *
 * A source needs reading when it has never been read, when channels.json now asks for more pages than were read, or
 * when it was last read more than 25 days ago (YouTube's rules ask that stored data be refreshed within 30 days;
 * --stale=<days> changes this). Those are read first-things-first (never read, then short of pages, then oldest) until
 * the budget is spent; every other source keeps the songs it has. So a catalogue bigger than one day's quota is built,
 * and kept fresh, by running this once a day. `read` in the file says when each channel was last read, and how deep.
 *
 * What goes in: music uploads that their owner lets other sites embed, from the channels in channels.json (each one's
 * newest uploads without its Shorts, and its 200 most-watched uploads of all time, where the old hits are) and from the
 * most-popular music charts of India and a few other countries; and, with --popular, the songs on Kworb's public lists of
 * YouTube's most-viewed music videos that none of those has (tagged "Popular", looked up again like any source when
 * they are older than --stale days). What is kept: title, channel, video id, length,
 * publish date, views and the first words of the description (so a singer named only in the description can still be
 * found). Nothing else.
 *
 * A source that fails (quota out, channel gone) keeps the songs the catalogue already had for it, so a build that runs
 * out of quota half way never leaves the catalogue smaller than it was.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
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
  /** How many pages of 50 uploads to read, newest first. 0 reads only its most-watched uploads. */
  pages: number
  /** Lo-fi and study channels: long mixes (up to 4 hours) are welcome as well as single tracks. */
  long?: boolean
}

interface Catalogue {
  builtAt: string
  count: number
  tags: Record<string, number>
  /** Each channel's last full read: when, and how many pages of newest uploads. */
  read?: Record<string, { at: string; pages: number }>
  /** When the "Popular" songs were last looked up. */
  popularAt?: string
  tracks: Track[]
}

const arg = (name: string) => process.argv.find((entry) => entry.startsWith(`--${name}=`))?.slice(name.length + 3)
const BUDGET = Number(arg('budget') ?? 9900)
const STALE_DAYS = Number(arg('stale') ?? 25)
const ALL = process.argv.includes('--all')
const POPULAR = process.argv.includes('--popular') || Boolean(arg('only')?.split(',').some((tag) => tag.trim() === 'Popular'))

/** The countries whose most-popular music chart is read: India first, then where many students' tastes also come from. */
const CHARTS = ['IN', 'US', 'GB', 'PK', 'AE', 'CA', 'AU', 'KR', 'BD', 'NP']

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

/**
 * The video ids on Kworb's public lists of YouTube's most-viewed music videos: of all time, of each year (by views in the
 * year, and by the year it came out), and each of some 1,700 artists' 25 most-viewed. Some 1,800 small pages, read four
 * at a time; a page that fails is passed over.
 */
async function chartedIds(): Promise<string[]> {
  const site = 'https://kworb.net/youtube/'
  const page = async (path: string) => {
    try {
      const res = await fetch(site + path)
      return res.ok ? await res.text() : ''
    } catch {
      return ''
    }
  }
  const lists = ['topvideos.html', 'topvideos_100m.html']
  for (let year = 2010; year <= new Date().getFullYear(); year++) lists.push(`topvideos${year}.html`, `topvideos_published_${year}.html`)
  const artists = new Set([...(await page('archive.html')).matchAll(/href="(artist\/[\w-]+\.html)"/g)].map((m) => m[1]))
  const queue = [...lists, ...artists]
  const ids = new Set<string>()
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let path = queue.shift(); path; path = queue.shift()) for (const m of (await page(path)).matchAll(/video\/([\w-]{11})\.html/g)) ids.add(m[1])
    }),
  )
  console.log(`charts' lists: ${lists.length + artists.size} pages, ${ids.size} songs`)
  return [...ids]
}

/** Channels of nursery rhymes and kids' songs, which fill the all-time most-viewed lists. */
const FOR_KIDS = /nursery|rhymes|kids|children|toddler|preschool|cocomelon|pinkfong|chuchu|infobells|babybus|baby ?shark|cantajuego|antoniano|haschak|cartoon/i

/**
 * A song from the charts' lists is kept with this many views or more: the lists hold every song of some 1,700 artists
 * worldwide (114,000 songs, most of them local hits elsewhere with a few million views); the songs everyone knows have
 * tens of millions.
 */
const POPULAR_VIEWS = 50_000_000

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

// --only=Shubh,Badshah: fetch just those sources and keep everything else already in the catalogue.
const ONLY = arg('only')?.split(',').map((tag) => tag.trim())
const previous: Catalogue | null = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Catalogue) : null
const existing = previous?.tracks ?? []
// A catalogue from before `read` was kept: every channel then in it counts as read when it was built, as deep as asked now.
const lastRead: Record<string, { at: string; pages: number }> =
  previous?.read ??
  Object.fromEntries(SOURCES.filter((source) => previous?.tags[source.tag]).map((source) => [source.channel, { at: previous!.builtAt, pages: source.pages }]))

const now = Date.now()
const staleBefore = new Date(now - STALE_DAYS * 86_400_000).toISOString()
const needs = (source: Source) => {
  const last = lastRead[source.channel]
  return !last || last.pages < source.pages || last.at < staleBefore
}
const selected = SOURCES.filter((source) => (ONLY ? ONLY.includes(source.tag) : ALL || needs(source)))
const rank = (source: Source) => {
  const last = lastRead[source.channel]
  return !last ? '0' : last.pages < source.pages ? `1${last.at}` : `2${last.at}`
}
selected.sort((a, b) => rank(a).localeCompare(rank(b)))

// A tag none of whose sources is read this time keeps its songs as they are.
const readTags = new Set(SOURCES.filter((source) => selected.includes(source)).map((source) => source.tag))
for (const track of existing) if (track.g !== 'Chart' && !readTags.has(track.g)) found.set(track.i, track)

/** Tags whose every source was read in full this time; the others keep the songs they had (see the end). */
const read = new Set<string>()
const done = new Set<Source>()
let chartFailed = false
let outOfQuota = false
let overBudget = false
console.log(`${selected.length} of ${SOURCES.length} sources to read, budget ${BUDGET} points`)
function keep(video: Video, tag: string, long: boolean) {
  const length = seconds(video.contentDetails.duration)
  const { snippet } = video
  if (!video.status.embeddable || video.status.privacyStatus !== 'public') return
  if (snippet.liveBroadcastContent && snippet.liveBroadcastContent !== 'none') return
  // "BTS" is "behind the scenes" in most titles, but it is also the band, whose songs carry its Korean name as well.
  if (NOT_A_SONG.test(snippet.title.includes('방탄소년단') ? snippet.title.replace(/\bBTS\b/g, '') : snippet.title)) return
  if (!['10', '24'].includes(snippet.categoryId)) return
  if (length < 100 || length > (long ? 4 * 3600 : 660)) return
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

// 1. The most-popular music right now, in India and a few other countries.
for (const region of ONLY || BUDGET < 100 ? [] : CHARTS) {
  try {
    let token: string | undefined
    for (let page = 0; page < 4; page++) {
      const chart = await api<{ items: Video[]; nextPageToken?: string }>('videos', {
        part: 'snippet,contentDetails,statistics,status',
        chart: 'mostPopular',
        videoCategoryId: '10',
        regionCode: region,
        maxResults: '50',
        ...(token ? { pageToken: token } : {}),
      })
      chart.items.forEach((video) => keep(video, 'Chart', false))
      token = chart.nextPageToken
      if (!token) break
    }
  } catch (error) {
    // A country without a music chart answers 404 or 400; the others still count.
    console.log('chart', region, 'FAILED:', String(error).slice(0, 90))
    if (String(error).includes('quota')) {
      outOfQuota = true
      chartFailed = true
      break
    }
  }
}
if (!ONLY && BUDGET >= 100 && !chartFailed) read.add('Chart')
if (ONLY || BUDGET < 100) for (const track of existing) if (track.g === 'Chart' && !found.has(track.i)) found.set(track.i, track)
console.log('charts:', found.size, 'songs so far')

/** The video ids in one of a channel's lists, up to `pages` pages of 50; null when the channel has no such list. */
async function listOf(playlistId: string, pages: number): Promise<string[] | null> {
  const ids: string[] = []
  let next: string | undefined
  for (let page = 0; page < pages; page++) {
    let list: { items: { contentDetails: { videoId: string } }[]; nextPageToken?: string }
    try {
      list = await api('playlistItems', { part: 'contentDetails', playlistId, maxResults: '50', ...(next ? { pageToken: next } : {}) })
    } catch (error) {
      if (page === 0 && String(error).includes('failed: 404')) return null
      throw error
    }
    ids.push(...list.items.map((item) => item.contentDetails.videoId))
    next = list.nextPageToken
    if (!next) break
  }
  return ids
}

// 2. Each channel's newest uploads (its long-form list, so Shorts do not use up the pages; the full list where a
//    channel has no long-form one) and its 200 most-watched uploads.
for (const source of selected) {
  if (outOfQuota) break
  // A source costs about one point per page it lists and one per 50 videos it looks up.
  if (points + 2 * (source.pages + 4) > BUDGET) {
    overBudget = true
    break
  }
  const before = found.size
  const suffix = source.channel.slice(2)
  try {
    const newest = source.pages > 0 ? ((await listOf('UULF' + suffix, source.pages)) ?? (await listOf('UU' + suffix, source.pages)) ?? []) : []
    const popular = (await listOf('UULP' + suffix, 4)) ?? []
    const ids = [...new Set([...newest, ...popular])]
    for (const video of await videosOf(ids)) keep(video, source.tag, Boolean(source.long))
    done.add(source)
    lastRead[source.channel] = { at: new Date().toISOString(), pages: source.pages }
    console.log(source.tag.padEnd(24), 'read', String(newest.length).padStart(4), 'new +', String(popular.length).padStart(3), 'most watched, kept', found.size - before)
  } catch (error) {
    console.log(source.tag.padEnd(24), 'FAILED, keeps its old songs:', String(error).slice(0, 90))
    if (String(error).includes('quota')) outOfQuota = true
  }
}
for (const source of selected) if (SOURCES.every((other) => other.tag !== source.tag || done.has(other))) read.add(source.tag)

// 3. The songs people play most, by the charts, that no source above has, tagged "Popular": with --popular, the songs
//    on Kworb's lists; and the ones found that way before, looked up again when they are older than --stale days.
const popularBefore = existing.filter((track) => track.g === 'Popular').map((track) => track.i)
let popularAt = previous?.popularAt
const popularStale = popularBefore.length > 0 && (!popularAt || popularAt < staleBefore)
if ((!ONLY || ONLY.includes('Popular')) && !outOfQuota && (POPULAR || popularStale)) {
  const charted = POPULAR ? await chartedIds() : []
  // The ones found before first when they are due to be looked up again, then the lists' in their order (the
  // most-viewed lists first); never a song the catalogue already has from elsewhere.
  const refresh = popularStale ? popularBefore : []
  const ids = [...new Set([...refresh, ...charted])].filter((id) => !found.has(id) || (popularStale && found.get(id)!.g === 'Popular'))
  // As many as the budget allows; the rest wait for the next run.
  const room = Math.max(0, (BUDGET - points) * 50)
  if (ids.length > room) {
    overBudget = true
    console.log(`Popular: ${ids.length} songs to look up, ${room} within the budget: run again to carry on`)
  }
  const before = found.size
  let looked = 0
  try {
    for (; looked < Math.min(ids.length, room); looked += 50) {
      const page = ids.slice(looked, Math.min(looked + 50, room))
      const videos = await videosOf(page)
      // Looked up again: the ones gone, or no longer to be embedded, drop out.
      for (const id of page) if (found.get(id)?.g === 'Popular') found.delete(id)
      for (const video of videos) {
        if (FOR_KIDS.test(video.snippet.channelTitle) || Number(video.statistics?.viewCount ?? 0) < POPULAR_VIEWS) continue
        keep(video, 'Popular', false)
      }
    }
    if (popularStale ? looked >= refresh.length : !popularAt) popularAt = new Date().toISOString()
  } catch (error) {
    // What was looked up so far stays; the rest keep their old songs.
    console.log('Popular stopped:', String(error).slice(0, 90))
    if (String(error).includes('quota')) outOfQuota = true
  }
  console.log(`Popular                  looked up ${Math.min(looked, ids.length)} of ${ids.length}, ${found.size - before} more songs`)
}

// 4. A source that failed, or was not reached before the quota ran out, keeps the songs it had.
const known = new Set([...SOURCES.map((source) => source.tag), 'Chart'])
let kept = 0
for (const track of existing) {
  if (found.has(track.i) || read.has(track.g) || !known.has(track.g)) continue
  found.set(track.i, track)
  kept++
}
if (kept) console.log(`kept ${kept} songs from the last build for sources not read in full this time`)
if (outOfQuota) console.log('YouTube quota ran out: run again after it resets (midnight Pacific time) to finish.')
const left = selected.filter((source) => !done.has(source)).length
if (overBudget || left) console.log(`${left} sources still to read${overBudget ? ' (budget reached)' : ''}: run again tomorrow to carry on.`)

const tracks = [...found.values()].sort((a, b) => b.v - a.v)
const byTag: Record<string, number> = {}
for (const track of tracks) byTag[track.g] = (byTag[track.g] ?? 0) + 1
const catalogue: Catalogue = { builtAt: new Date().toISOString(), count: tracks.length, tags: byTag, read: lastRead, popularAt, tracks }
writeFileSync(OUT, JSON.stringify(catalogue))
console.log(`\n${tracks.length} songs written to src/lib/music/catalogue.json (${(JSON.stringify(catalogue).length / 1048576).toFixed(2)} MB)`)
console.log('from this year (2026):', tracks.filter((track) => track.p >= '2026-01-01').length)
console.log('YouTube quota spent by this build: about', points, 'points of 10,000')
