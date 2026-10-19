import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { progressBody } from '@/lib/learning-progress'
import { isAnswered } from '@/lib/scoring'

/**
 * Saves, and clears, a signed-in student's place in a paper in learning mode. The row is the student's own (row-level
 * security), so nothing here can touch anyone else's.
 */

export async function PUT(request: NextRequest) {
  const parsed = progressBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'That progress could not be read.' }, { status: 400 })
  const { setId, responses, marked, checked, position } = parsed.data

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Sign in to save your progress.' }, { status: 401 })

  const { error } = await supabase
    .from('learning_progress')
    .upsert({
      user_id: user.id,
      set_id: setId,
      responses,
      marked,
      checked,
      position,
      answered: Object.values(responses).filter((response) => isAnswered(response)).length,
      updated_at: new Date().toISOString(),
    })
  if (error) return Response.json({ error: 'Your progress could not be saved.' }, { status: 500 })
  return Response.json({ saved: true })
}

export async function DELETE(request: NextRequest) {
  const setId = z.string().uuid().safeParse(request.nextUrl.searchParams.get('setId'))
  if (!setId.success) return Response.json({ error: 'That paper could not be found.' }, { status: 400 })

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 })

  const { error } = await supabase.from('learning_progress').delete().eq('user_id', user.id).eq('set_id', setId.data)
  if (error) return Response.json({ error: 'Your progress could not be cleared.' }, { status: 500 })
  return Response.json({ cleared: true })
}
