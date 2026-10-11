import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NextResponse, type NextRequest } from 'next/server'
import { makeIndex, normalise, type Hit, type Track } from '@/lib/music/search'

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
    index = makeIndex(tracks)
  }
  return index
}

/**
 * The answers to the last searches, newest last, so the searches many students make (the quick-search names, a new
 * hit everyone is after) cost a lookup instead of a pass over every song.
 */
const recent = new Map<string, Hit[]>()
const RECENT_MAX = 2000

function answer(q: string): Hit[] {
  const key = q.trim() ? `?${normalise(q)}` : ''
  const kept = recent.get(key)
  if (kept) {
    recent.delete(key)
    recent.set(key, kept)
    return kept
  }
  const hits = q.trim() ? songs().searchSmart(q, 30).hits : songs().popular(10)
  recent.set(key, hits)
  if (recent.size > RECENT_MAX) recent.delete(recent.keys().next().value!)
  return hits
}

export function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get('q') ?? '').slice(0, 80)
  return NextResponse.json({ results: answer(q), searched: Boolean(q.trim()) }, { headers: { 'Cache-Control': 'public, max-age=300' } })
}
