import { createClient, getCurrentProfile, isStaff, isTeacher } from '@/lib/supabase/server'
import { getSeoCatalogue } from '@/lib/seo/catalogue'
import { getWeekwise } from '@/lib/weekwise'
import { getImportant } from '@/lib/important'
import { getMistakeBank, getMyAttempts, summariseMyAttempts } from '@/lib/queries'

export const dynamic = 'force-dynamic'

/**
 * Who is signed in, and the little of their own progress the public pages
 * show: the best score on each set they have sat, and how many mistakes are
 * still to fix.
 *
 * The catalogue pages are rendered once and served to everyone from the
 * CDN, so they cannot know who is looking. The browser asks here instead,
 * once per visit, and only when it holds a session — a crawler or a
 * signed-out visitor never calls it.
 */
export async function GET() {
  const profile = await getCurrentProfile()
  if (!profile) return Response.json({ profile: null }, { headers: { 'Cache-Control': 'private, no-store' } })

  const [attempts, mistakes, progress] = await Promise.all([getMyAttempts(300), getMistakeBank(), myProgress()])
  const { bySet } = summariseMyAttempts(attempts)

  return Response.json(
    {
      profile: {
        name: profile.displayName,
        email: profile.email,
        avatarUrl: profile.avatarUrl,
        staff: isStaff(profile),
        teacher: isTeacher(profile),
      },
      best: Object.fromEntries(bySet),
      progress,
      mistakesDue: mistakes.filter((mistake) => mistake.state !== 'fixed').length,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
}

/**
 * How far the student is through each paper they have started in learning mode: the questions answered out of the paper's
 * questions, for the percentage on its card. A paper with nothing answered is left out.
 */
async function myProgress(): Promise<Record<string, { answered: number; total: number }>> {
  try {
    const supabase = await createClient()
    const { data } = await supabase
      .from('learning_progress')
      .select('set_id, answered')
      .gt('answered', 0)
      .order('updated_at', { ascending: false })
      .limit(300)
    if (!data?.length) return {}
    const [catalogue, weekwise, important] = await Promise.all([getSeoCatalogue(), getWeekwise(), getImportant()])
    const sizes = new Map<string, number>([
      ...weekwise.flatMap((entry) => entry.weeks.map((week) => [week.setId, week.questions] as const)),
      ...important.flatMap((entry) => entry.exams.map((exam) => [exam.setId, exam.questions] as const)),
    ])
    const result: Record<string, { answered: number; total: number }> = {}
    for (const row of data as { set_id: string; answered: number }[]) {
      const total = catalogue.paperBySetId.get(row.set_id)?.questionCount ?? sizes.get(row.set_id) ?? 0
      if (total > 0) result[row.set_id] = { answered: Math.min(row.answered, total), total }
    }
    return result
  } catch {
    return {}
  }
}
