import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NextResponse, type NextRequest } from 'next/server'
import { makeIndex, type Track } from '@/lib/music/search'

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

export function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get('q') ?? '').slice(0, 80)
  const results = q.trim() ? songs().searchSmart(q, 30).hits : songs().popular(10)
  return NextResponse.json({ results, searched: Boolean(q.trim()) }, { headers: { 'Cache-Control': 'public, max-age=300' } })
}
