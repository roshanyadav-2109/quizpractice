import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  if (process.env.NODE_ENV === 'development' && process.env.LOCAL_WELCOME_AUDIO_PREVIEW === '1') {
    return NextResponse.json(
      { enabled: true, videoId: 'qWH6AYyzQJE', duration: 24, startsAt: null, endsAt: null },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('site_audio_settings')
    .select('video_id, duration, enabled, starts_at, ends_at')
    .eq('id', 1)
    .maybeSingle()

  if (error || !data) {
    return NextResponse.json({ enabled: false }, { headers: { 'Cache-Control': 'no-store' } })
  }

  return NextResponse.json(
    {
      enabled: data.enabled,
      videoId: data.video_id,
      duration: data.duration,
      startsAt: data.starts_at,
      endsAt: data.ends_at,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
