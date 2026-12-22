import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getCurrentProfile } from '@/lib/supabase/server'
import { mayReadQuestion } from '@/lib/access'
import { contentClient } from '@/lib/supabase/content'
import { parseGuide } from '@/lib/guided-help/types'

/**
 * A question's step-by-step help, handed out a few steps at a time: `?upto=n` returns steps 0 to n and says how many
 * there are in all, so the page never holds a step the student has not reached. The idea in plain words (`concept`) comes whole: it holds no code and no final answer. The same access rule as the
 * explanations: signed in, and the question's paper opened (may_read_question).
 */
export async function GET(request: Request, { params }: { params: Promise<{ questionId: string }> }) {
  const { questionId } = await params
  if (!z.string().uuid().safeParse(questionId).success) {
    return NextResponse.json({ error: 'Not a question id.' }, { status: 400 })
  }
  const params2 = new URL(request.url).searchParams
  const wantsDetail = params2.get('detail') === '1'
  const upto = z.coerce.number().int().min(0).max(60).catch(0).parse(new URL(request.url).searchParams.get('upto') ?? 0)

  const profile = await getCurrentProfile()
  if (!profile) return NextResponse.json({ error: 'Sign in with Google to see the help.' }, { status: 401 })
  if (!(await mayReadQuestion(questionId))) {
    return NextResponse.json({ error: 'Open this question’s paper to see its help.' }, { status: 403 })
  }

  const { data, error } = await contentClient().from('question_guides').select('steps').eq('question_id', questionId).maybeSingle()
  if (error) return NextResponse.json({ error: 'Could not load the help.' }, { status: 502 })
  const { concept, detail, steps } = data ? parseGuide(data.steps) : { concept: null, detail: null, steps: [] }
  // The long explanation goes with the solution, not with the help: it is its own request, made from the Solution tab.
  if (wantsDetail) return NextResponse.json({ detail }, { headers: { 'Cache-Control': 'private, max-age=60' } })
  return NextResponse.json({ total: steps.length, concept, steps: steps.slice(0, upto + 1) }, { headers: { 'Cache-Control': 'private, max-age=60' } })
}
