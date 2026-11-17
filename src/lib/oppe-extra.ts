import { unstable_cache } from 'next/cache'
import { contentClient } from '@/lib/supabase/content'
import { TAG } from '@/lib/cache'
import { shortName } from '@/lib/seo/names'
import type { Subject } from '@/types/db'

/**
 * The OPPE extra questions section: for each OPPE course, extra practice questions written by topic, easy to hard, in the
 * three kinds of question an OPPE has (Data types, Data Processing, and I/O based). Like Week-wise, each topic is a set of the
 * course's "OPPE extra questions" paper (an exam type that is never listed as an exam), and a topic with nothing
 * published is simply not listed. Nothing shows for a course until it has a published topic.
 *
 * OPPE_EXTRA_PREVIEW_DRAFTS=1 shows drafts too, for a developer's own machine; never set in production.
 */
const EXAM_SLUG = 'oppe-extra'
const PREVIEW = () => process.env.OPPE_EXTRA_PREVIEW_DRAFTS === '1'

type SubjectRow = Pick<Subject, 'id' | 'name' | 'slug' | 'code' | 'aliases'> & { short_name?: string | null }

export interface ExtraTopic {
  /** "Numbers and digits" */
  topic: string
  setId: string
  paperId: string
  questions: number
  marks: number
}

export interface ExtraSubject {
  subject: SubjectRow
  topics: ExtraTopic[]
}

/** "OPPE 1, Practice: Loops and patterns" -> "Loops and patterns" */
const topicOf = (title: string | null) => (title ?? '').replace(/^.*?Practice:\s*/i, '').replace(/^OPPE\s*\d?,?\s*/i, '').trim() || 'Practice'

async function readExtra(preview: boolean): Promise<ExtraSubject[]> {
  const db = contentClient()
  const { data: exam } = await db.from('exam_types').select('id').eq('slug', EXAM_SLUG).maybeSingle<{ id: string }>()
  if (!exam) return []

  let papersQuery = db
    .from('question_papers')
    .select('id, title, created_at, subject:subjects(id, name, slug, code, aliases, short_name)')
    .eq('exam_type_id', exam.id)
    .order('created_at')
  if (!preview) papersQuery = papersQuery.eq('status', 'published')
  const { data: papers } = await papersQuery
  const paperRows = (papers ?? []) as unknown as { id: string; title: string | null; subject: SubjectRow | null }[]
  if (!paperRows.length) return []

  const { data: sets } = await db.from('question_sets').select('id, paper_id').in('paper_id', paperRows.map((paper) => paper.id))
  const setOf = new Map(((sets ?? []) as { id: string; paper_id: string }[]).map((set) => [set.paper_id, set.id]))

  const result = new Map<string, ExtraSubject>()
  for (const paper of paperRows) {
    const setId = setOf.get(paper.id)
    if (!paper.subject || !setId) continue
    let query = db.from('questions').select('marks').eq('set_id', setId)
    if (!preview) query = query.eq('status', 'published')
    const { data } = await query
    const rows = (data ?? []) as { marks: number | string }[]
    if (!rows.length) continue
    const entry = result.get(paper.subject.id) ?? { subject: paper.subject, topics: [] }
    entry.topics.push({ topic: topicOf(paper.title), setId, paperId: paper.id, questions: rows.length, marks: rows.reduce((sum, row) => sum + Number(row.marks), 0) })
    result.set(paper.subject.id, entry)
  }
  return [...result.values()].sort((a, b) => a.subject.name.localeCompare(b.subject.name))
}

const readShared = unstable_cache(() => readExtra(false), ['qp-shared', 'oppe-extra'], { tags: [TAG.catalogue], revalidate: 60 * 60 })

/** Every OPPE course that has at least one published topic, with its topics in the order they were added. */
export async function getOppeExtra(): Promise<ExtraSubject[]> {
  return PREVIEW() ? readExtra(true) : readShared()
}

export async function getOppeExtraSubject(slug: string): Promise<ExtraSubject | null> {
  return (await getOppeExtra()).find((entry) => entry.subject.slug === slug) ?? null
}

export const oppeExtraPaths = {
  index: '/oppe-extra',
  hub: (slug: string) => `/oppe-extra/${slug}`,
}

export const oppeExtraTitles = {
  indexHeading: 'OPPE extra questions for IITM BS courses',
  hubHeading: (subject: SubjectRow) => `${shortName(subject)} OPPE extra questions`,
}
