import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NextResponse, type NextRequest } from 'next/server'
import { makeIndex, normalise, type Hit, type Track } from '@/lib/music/search'
import { liveSongs, searchLive } from '@/lib/music/live'

/**
 * Song search for the focus-music player, answered from the catalogue held in memory: no YouTube request, no
 * database request. An empty search returns what is popular this year. Open to anyone: it costs a lookup in memory.
 *
 * The catalogue (src/lib/music/catalogue.json, about 19 MB, kept out of git and put in place by deploy.sh) is read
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
const recent = new Map<string, Hit[]>()
const RECENT_MAX = 2000

/** Fewer hits than this sends the search to YouTube's own search too (when the day's live searches allow). */
const FEW = 5

async function answer(q: string, visitor: string): Promise<Hit[]> {
  const key = q.trim() ? `?${normalise(q)}` : ''
  const kept = recent.get(key)
  if (kept) {
    recent.delete(key)
    recent.set(key, kept)
    return kept
  }
  let hits = q.trim() ? songs().searchSmart(q, 30).hits : songs().popular(10)
  // The catalogue has little for this: ask YouTube, keep what it finds for everyone, and search again.
  if (q.trim() && hits.length < FEW) {
    const found = await searchLive(q, visitor, (id) => songs().has(id))
    if (found.length > 0) {
      songs().add(found)
      recent.clear()
      hits = songs().searchSmart(q, 30).hits
    }
  }
  recent.set(key, hits)
  if (recent.size > RECENT_MAX) recent.delete(recent.keys().next().value!)
  return hits
}

export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get('q') ?? '').slice(0, 80)
  const visitor = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  return NextResponse.json({ results: await answer(q, visitor), searched: Boolean(q.trim()) }, { headers: { 'Cache-Control': 'public, max-age=300' } })
}
