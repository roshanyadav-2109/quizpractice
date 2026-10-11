/**
 * Adds singers', bands' and labels' YouTube channels to scripts/music/channels.json, found by handle (1 quota point a
 * try; YouTube's 100-point search only for a group marked `search`). A channel is accepted when its name matches and it
 * has a real audience (200,000 or more subscribers). Then the TOPICS below: channels found by what they play.
 *
 *   npx tsx scripts/music/add-channels.mts
 *
 * Then fetch their songs with: npx tsx scripts/music/build-catalogue.mts (it reads new channels first)
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const env = Object.fromEntries(
  readFileSync(fileURLToPath(new URL('../../.env.local', import.meta.url)), 'utf8')
    .split('\n')
    .filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()]),
)
const KEY = env.YOUTUBE_API_KEY
if (!KEY) throw new Error('YOUTUBE_API_KEY is not in .env.local')

// [name, extra handles to try]; pages of 50 uploads to read for each group (0: only the channel's 200 most-watched
// uploads, for channels that post much besides songs). Names already in channels.json are skipped without a lookup.
// The list holds only the next batch to try: a name that matched no handle costs up to 5 points every time it is tried,
// so a batch is emptied once it has run (what it found is in channels.json). `search: true` lets a group fall back to
// YouTube's search (100 points a name) when no handle matches; use it only for names that matter. `long: true` takes
// long mixes as well as single tracks (lo-fi, study music).
const GROUPS: { pages: number; search?: boolean; long?: boolean; names: (string | [string, ...string[]])[] }[] = [
  // Add the next names here, e.g. { pages: 3, names: ['Singer One', ['Band Two', 'bandtwoofficial']] }.
]

// Channels found by topic rather than by name: YouTube's search (100 points for up to 50 results) for channels by name
// (`by: 'channel'`) or for videos, taking the channels that posted them (`by: 'video'`: better for slowed + reverb and
// lo-fi, whose channels are called anything), keeping only those with a big audience. Their names are not checked
// against anything, so read the log and take out any that are not music before building. Already searched by channel
// name (found little; not worth repeating): hindi lofi slowed reverb, slowed and reverb songs, punjabi slowed reverb,
// lofi hip hop beats, phonk music, bollywood mashup, study music piano instrumental.
const TOPICS: { query: string; by: 'channel' | 'video'; pages: number; long?: boolean; minSubs: number }[] = [
  { query: 'slowed reverb hindi songs', by: 'video', pages: 4, long: true, minSubs: 200_000 },
  { query: 'lofi slowed reverb bollywood', by: 'video', pages: 4, long: true, minSubs: 200_000 },
  { query: 'punjabi slowed reverb songs', by: 'video', pages: 4, long: true, minSubs: 200_000 },
  { query: 'slowed reverb english songs', by: 'video', pages: 4, long: true, minSubs: 200_000 },
  { query: 'tamil lofi slowed reverb', by: 'video', pages: 4, long: true, minSubs: 200_000 },
  { query: 'telugu lofi songs', by: 'video', pages: 4, long: true, minSubs: 200_000 },
  { query: 'lofi mashup hindi', by: 'video', pages: 4, long: true, minSubs: 200_000 },
]

interface Channel { id: string; snippet: { title: string }; statistics: { subscriberCount?: string; videoCount?: string } }

let points = 0
async function api<T>(path: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key: KEY })}`)
  points += path === 'search' ? 100 : 1
  if (!res.ok) throw new Error(`${path}: ${res.status} ${(await res.text()).slice(0, 160)}`)
  return (await res.json()) as T
}
async function channelByHandle(handle: string): Promise<Channel | undefined> {
  return (await api<{ items?: Channel[] }>('channels', { part: 'snippet,statistics', forHandle: `@${handle}` })).items?.[0]
}
/** YouTube's search for a channel by name (100 points), then the top three results' details (1 point). */
async function channelsBySearch(name: string): Promise<Channel[]> {
  const found = await api<{ items?: { id: { channelId: string } }[] }>('search', { part: 'snippet', type: 'channel', q: name, maxResults: '3' })
  const ids = (found.items ?? []).map((item) => item.id.channelId)
  return ids.length ? ((await api<{ items?: Channel[] }>('channels', { part: 'snippet,statistics', id: ids.join(',') })).items ?? []) : []
}
const norm = (text: string) => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

const file = fileURLToPath(new URL('./channels.json', import.meta.url))
const channels = JSON.parse(readFileSync(file, 'utf8')) as { tag: string; channel: string; pages: number; long?: boolean }[]
const have = new Set(channels.map((entry) => entry.channel))
const added: string[] = []
const missing: string[] = []

const tags = new Set(channels.map((entry) => entry.tag))
const accepted = (name: string, channel: Channel | undefined): channel is Channel => {
  if (!channel) return false
  const a = norm(name)
  const b = norm(channel.snippet.title)
  return Number(channel.statistics.subscriberCount ?? 0) >= 200_000 && Number(channel.statistics.videoCount ?? 0) > 3 && b.length > 0 && (b.includes(a) || a.includes(b))
}

for (const group of GROUPS) {
  for (const entry of group.names) {
    const [name, ...extra] = Array.isArray(entry) ? entry : [entry]
    if (tags.has(name)) continue
    const base = name.replace(/[^A-Za-z0-9]/g, '')
    let hit: Channel | undefined
    for (const handle of [...new Set([...extra, base, `${base}Official`, `${base}Music`, `${base}VEVO`])]) {
      const channel = await channelByHandle(handle)
      if (accepted(name, channel)) {
        hit = channel
        break
      }
    }
    if (!hit && group.search) hit = (await channelsBySearch(name)).find((channel) => accepted(name, channel))
    if (!hit) {
      missing.push(name)
      continue
    }
    if (have.has(hit.id)) {
      console.log(name.padEnd(22), 'already in the list')
      continue
    }
    have.add(hit.id)
    tags.add(name)
    channels.push({ tag: name, channel: hit.id, pages: group.pages, ...(group.long ? { long: true } : {}) })
    added.push(name)
    console.log(name.padEnd(22), '->', hit.snippet.title.slice(0, 28).padEnd(28), Math.round(Number(hit.statistics.subscriberCount) / 1000) + 'k subs')
  }
}
for (const topic of TOPICS) {
  const found = await api<{ items?: { id: { channelId?: string }; snippet: { channelId: string } }[] }>('search', {
    part: 'snippet',
    type: topic.by,
    q: topic.query,
    maxResults: '50',
    ...(topic.by === 'video' ? { regionCode: 'IN' } : {}),
  })
  const ids = [...new Set((found.items ?? []).map((item) => item.id.channelId ?? item.snippet.channelId))].filter((id) => !have.has(id)).slice(0, 50)
  const details = ids.length ? ((await api<{ items?: Channel[] }>('channels', { part: 'snippet,statistics', id: ids.join(',') })).items ?? []) : []
  for (const channel of details) {
    if (Number(channel.statistics.subscriberCount ?? 0) < topic.minSubs || Number(channel.statistics.videoCount ?? 0) < 20) continue
    const tag = channel.snippet.title.trim().slice(0, 40)
    if (have.has(channel.id) || tags.has(tag)) continue
    have.add(channel.id)
    tags.add(tag)
    channels.push({ tag, channel: channel.id, pages: topic.pages, ...(topic.long ? { long: true } : {}) })
    added.push(tag)
    console.log(`[${topic.query}]`.padEnd(34), tag.slice(0, 34).padEnd(34), Math.round(Number(channel.statistics.subscriberCount) / 1000) + 'k subs', channel.statistics.videoCount, 'videos')
  }
}

writeFileSync(file, JSON.stringify(channels, null, 1) + '\n')
console.log(`\nadded ${added.length}; no match: ${missing.join(', ')}`)
console.log('quota spent:', points, 'points')
