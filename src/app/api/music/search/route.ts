import { NextResponse, type NextRequest } from 'next/server'
import catalogue from '@/lib/music/catalogue.json'
import { makeIndex, type Track } from '@/lib/music/search'

/**
 * Song search for the focus-music player, answered from the catalogue held in memory: no YouTube request, no
 * database request. An empty search returns what is popular this year. Open to anyone: it costs a lookup in memory.
 */
const index = makeIndex(catalogue.tracks as Track[])

export function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get('q') ?? '').slice(0, 80)
  const results = q.trim() ? index.searchSmart(q, 30).hits : index.popular(10)
  return NextResponse.json({ results, searched: Boolean(q.trim()) }, { headers: { 'Cache-Control': 'public, max-age=300' } })
}
