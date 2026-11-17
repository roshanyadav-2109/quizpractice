import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { sittingDate } from '@/lib/seo/names'
import { paths } from '@/lib/seo/paths'
import { getWeekwise, weekwisePaths } from '@/lib/weekwise'
import { getOppeExtra, oppeExtraPaths } from '@/lib/oppe-extra'
import type { PaperEntry } from '@/lib/seo/catalogue'

/** How far back the home page's announcement bar looks. */
const WINDOW_DAYS = 30
/** The bar holds three at most: the newest updates, then the standing notice. */
const MAX_ITEMS = 3

export interface Announcement {
  key: string
  text: string
  href: string
}

/**
 * What is new, for the bar under the header on the home page, written from
 * the data so nobody has to remember to post it: papers whose video
 * solutions went live in the last month, then papers added in the last
 * month. Only published papers (those in the catalogue) are named. Newest
 * first, and the Week-wise questions notice always last.
 */
export async function getAnnouncements(papers: PaperEntry[]): Promise<Announcement[]> {
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString()
  const bySet = new Map(papers.map((paper) => [paper.setId, paper]))
  const admin = createAdminClient()

  const [videos, added] = await Promise.all([
    // Only when each video was approved and which set it belongs to: never the link itself.
    admin
      .from('solutions')
      .select('created_at, questions!inner(set_id)')
      .eq('status', 'approved')
      .not('video_url', 'is', null)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(500),
    admin
      .from('question_papers')
      .select('id, created_at')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(500),
  ])
  if (videos.error) console.error(`announcements: videos failed — ${videos.error.message}`)
  if (added.error) console.error(`announcements: new papers failed — ${added.error.message}`)

  const items: Announcement[] = []

  // One line per paper that has video solutions, newest video first.
  const seenSets = new Set<string>()
  for (const row of (videos.data ?? []) as unknown as { questions: { set_id: string } | null }[]) {
    const paper = row.questions ? bySet.get(row.questions.set_id) : undefined
    if (!paper || seenSets.has(paper.setId)) continue
    seenSets.add(paper.setId)
    items.push({
      key: `video-${paper.setId}`,
      text: `Video solutions are out for ${paper.subject.name} ${paper.examType.name}${paper.sessionDate ? ` of ${sittingDate(paper.sessionDate)}` : ''}`,
      href: paper.path,
    })
  }

  // New papers, one line per subject and exam, newest first.
  const newPaperIds = new Set((added.data ?? []).map((row) => row.id))
  const groups = new Map<string, PaperEntry[]>()
  for (const paper of papers) {
    if (!newPaperIds.has(paper.paperId) || paper.questionCount === 0) continue
    const key = `${paper.subject.id}:${paper.examType.id}`
    groups.set(key, [...(groups.get(key) ?? []), paper])
  }
  const order = [...newPaperIds]
  const firstAdded = (list: PaperEntry[]) => Math.min(...list.map((paper) => order.indexOf(paper.paperId)))
  for (const [key, list] of [...groups.entries()].sort((a, b) => firstAdded(a[1]) - firstAdded(b[1]))) {
    const [paper] = list
    const one = list.length === 1
    items.push({
      key: `new-${key}`,
      text: one
        ? `New paper: ${paper.subject.name} ${paper.examType.name}${paper.sessionDate ? ` of ${sittingDate(paper.sessionDate)}` : ''}`
        : `New papers: ${paper.subject.name} ${paper.examType.name}`,
      href: one ? paper.path : paths.subjectExam(paper.subject.slug, paper.examType.slug),
    })
  }

  // The Week-wise important questions, always, once any course has them.
  const weekwise = await getWeekwise()
  const oppeExtra = await getOppeExtra()
  const standing: Announcement[] = [
    // New OPPE extra practice questions, naming the courses that have them (a course appears here once it has a published topic).
    ...(oppeExtra.length
      ? [
          {
            key: 'oppe-extra',
            text: `New OPPE extra questions, basic to advanced: ${
              oppeExtra.length === 1
                ? oppeExtra[0].subject.name
                : `${oppeExtra.slice(0, -1).map((entry) => entry.subject.name).join(', ')} and ${oppeExtra.at(-1)!.subject.name}`
            }`,
            href: oppeExtra.length === 1 ? oppeExtraPaths.hub(oppeExtra[0].subject.slug) : oppeExtraPaths.index,
          },
        ]
      : []),
    ...(weekwise.length
      ? [{ key: 'weekwise', text: 'Week-wise important questions are now available for the Foundation subjects', href: weekwisePaths.index }]
      : []),
  ]

  return [...items.slice(0, MAX_ITEMS - standing.length), ...standing]
}
