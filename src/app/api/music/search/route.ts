import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NextResponse, type NextRequest } from 'next/server'
import { hasEveryWord, makeIndex, normalise, type Hit, type Track } from '@/lib/music/search'
import { liveSongs, searchLive } from '@/lib/music/live'
import { LIVE_BELOW } from '@/lib/music/config'
import { MIXES } from '@/lib/music/mixes'

/**
 * Song search for the focus-music player, answered from the catalogue held in memory: no YouTube request, no
 * database request. An empty search returns what is popular this year. Open to anyone: it costs a lookup in memory.
 *
 * The catalogue (src/lib/music/catalogue.json, about 50 MB, kept out of git and put in place by deploy.sh) is read
 * from disk by the first search of each server process, not bundled into the build: bundled, it added about 0.5 GB to
 * the build's peak memory (the server builds within 3 GB). A missing or broken file is logged and gives a search that
 * finds nothing.
 */
let index: ReturnType<typeof makeIndex> | null = null
function songs() {
  if (!index) {
    let tracks: Track[] = []
    try {
      tracks = (JSON.parse(readFileSync(join(process.cwd(), 'src/lib/music/catalogue.json'), 'utf8')) as { tracks: Track[] }).tracks
    } catch (error) {
      console.error('music search: the song catalogue could not be read:', String(error).slice(0, 160))
    }
    // Songs found by earlier live searches (YouTube's own search, for what the catalogue lacked) are part of the search too.
    const seen = new Set(tracks.map((track) => track.i))
    index = makeIndex([...tracks, ...liveSongs().filter((track) => !seen.has(track.i))])
  }
  return index
}

/**
 * The answers to the last searches, newest last, so the searches many students make (the quick-search names, a new
 * hit everyone is after) cost a lookup instead of a pass over every song.
 */
const recent = new Map<string, Answer>()

interface Answer {
  hits: Hit[]
  /** Fewer than LIVE_BELOW of the hits have every word typed (or the spelling it was put right to): the catalogue lacks it. */
  few: boolean
}

function answerOf(q: string): Answer {
  if (!q.trim()) return { hits: songs().popular(10), few: false }
  const { hits, corrected } = songs().searchSmart(q, 30)
  return { hits, few: hits.filter((found) => hasEveryWord(corrected ?? q, found)).length < LIVE_BELOW }
}
const RECENT_MAX = 2000

/**
 * `live`: the player asks with live=1 only once the typing has settled and the catalogue found too little (`few`); only
 * then does a search go to YouTube's own search too (when the day's live searches allow).
 */
async function answer(q: string, visitor: string, live: boolean): Promise<Answer> {
  const key = q.trim() ? `?${normalise(q)}` : ''
  const kept = recent.get(key)
  if (kept && !(live && kept.few)) {
    recent.delete(key)
    recent.set(key, kept)
    return kept
  }
  let result = answerOf(q)
  // The catalogue has little for this: ask YouTube, keep what it finds for everyone, and search again.
  if (live && result.few) {
    const found = await searchLive(q, visitor, (id) => songs().has(id))
    if (found.length > 0) {
      songs().add(found)
      recent.clear()
      result = answerOf(q)
    }
  }
  recent.set(key, result)
  if (recent.size > RECENT_MAX) recent.delete(recent.keys().next().value!)
  return result
}

/** How many songs a mix station is given at a time: some three hours of music. */
const MIX_SONGS = 50

export async function GET(request: NextRequest) {
  // ?mix=punjabi: a mix station's songs (src/lib/music/stations.ts), in a new order each time, so never kept by a cache.
  const mix = request.nextUrl.searchParams.get('mix')
  if (mix !== null) {
    const wanted = Object.hasOwn(MIXES, mix) ? MIXES[mix as keyof typeof MIXES] : null
    if (!wanted) return NextResponse.json({ results: [] }, { status: 404 })
    return NextResponse.json({ results: songs().mix(wanted.tags, wanted.not, MIX_SONGS) }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const q = (request.nextUrl.searchParams.get('q') ?? '').slice(0, 80)
  const visitor = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  const live = request.nextUrl.searchParams.get('live') === '1'
  const { hits, few } = await answer(q, visitor, live)
  return NextResponse.json({ results: hits, searched: Boolean(q.trim()), few }, { headers: { 'Cache-Control': 'public, max-age=300' } })
}
