import { z } from 'zod'
import { getSolutionsForQuestion } from '@/lib/queries'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { mayReadQuestion } from '@/lib/access'
import { parseYouTubeUrl } from '@/lib/youtube/url'

/**
 * An explanation's video, handed over only when a student presses Play.
 *
 * The explanations a student's browser receives (/api/solutions) say only that there is a video and what kind; the
 * link itself is asked for here, at the moment of playing, by someone signed in who may read the question, and every
 * hand-over is noted (video_plays, migration 0059). The answer is never stored: not by the browser, not by the CDN.
 *
 *   POST { questionId, solutionId }  →  { kind: 'youtube', id, start } | { kind: 'link', url }
 */

const bodySchema = z.object({ questionId: z.string().uuid(), solutionId: z.string().uuid() })
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'That request was not understood.' }, { status: 400, headers: NO_STORE })
  const { questionId, solutionId } = parsed.data

  const profile = await getCurrentProfile()
  if (!profile) return Response.json({ error: 'Sign in with Google to watch the video.' }, { status: 401, headers: NO_STORE })
  if (!(await mayReadQuestion(questionId))) {
    return Response.json({ error: 'Open this question’s paper to watch its video.' }, { status: 403, headers: NO_STORE })
  }

  let url: string | null = null
  try {
    // The approved explanations of this question (and its copies): the video must be one of theirs.
    const solutions = await getSolutionsForQuestion(questionId)
    url = solutions.find((solution) => solution.id === solutionId)?.video_url ?? null
  } catch {
    return Response.json({ error: 'The video could not be loaded. Try again.' }, { status: 502, headers: NO_STORE })
  }
  if (!url) return Response.json({ error: 'This explanation has no video.' }, { status: 404, headers: NO_STORE })

  const { error } = await createAdminClient()
    .from('video_plays')
    .insert({ user_id: profile.id, solution_id: solutionId, question_id: questionId })
  if (error) console.error(`video play not noted — ${error.message}`)

  const youtube = parseYouTubeUrl(url)
  return Response.json(youtube ? { kind: 'youtube', id: youtube.id, start: youtube.start } : { kind: 'link', url }, { headers: NO_STORE })
}
