import { unstable_cache } from 'next/cache'
import { contentClient } from '@/lib/supabase/content'
import { parseBlocks } from '@/lib/blocks/schema'
import { TAG } from '@/lib/cache'
import { shortName } from '@/lib/seo/names'
import type { QuestionWithOptions, Subject } from '@/types/db'

/**
 * The Week-wise important questions section: for each course, extra questions on the important patterns of week 1, week 2 and so on.
 *
 * A week's questions are a set of the course's "Week-wise practice" paper (an exam type that is never listed as an
 * exam), and each question is tagged with its course week (course_weeks, question_weeks: 0061). Nothing shows until
 * that paper and its questions are published, so a week with nothing published is simply not listed.
 *
 * WEEKWISE_PREVIEW_DRAFTS=1 shows drafts too. It is for a developer's own machine and is never set in production.
 */
const EXAM_SLUG = 'weekwise-practice'
const PREVIEW = () => process.env.WEEKWISE_PREVIEW_DRAFTS === '1'

type SubjectRow = Pick<Subject, 'id' | 'name' | 'slug' | 'code' | 'aliases'> & { short_name?: string | null }

export interface WeekEntry {
  weekNo: number
  topic: string
  setId: string
  questions: number
  marks: number
}

export interface WeekSubject {
  subject: SubjectRow
  weeks: WeekEntry[]
}

/** "week-03" → 3 */
function weekOf(setCode: string): number | null {
  const match = /^week-(\d{1,2})$/.exec(setCode)
  return match ? Number(match[1]) : null
}

async function readWeekwise(preview: boolean): Promise<WeekSubject[]> {
  const db = contentClient()
  const { data: exam } = await db.from('exam_types').select('id').eq('slug', EXAM_SLUG).maybeSingle<{ id: string }>()
  if (!exam) return []

  let papersQuery = db.from('question_papers').select('id, subject:subjects(id, name, slug, code, aliases, short_name)').eq('exam_type_id', exam.id)
  if (!preview) papersQuery = papersQuery.eq('status', 'published')
  const { data: papers } = await papersQuery
  const paperRows = (papers ?? []) as unknown as { id: string; subject: SubjectRow | null }[]
  if (!paperRows.length) return []

  const { data: sets } = await db.from('question_sets').select('id, paper_id, set_code').in('paper_id', paperRows.map((paper) => paper.id))
  const setRows = (sets ?? []) as { id: string; paper_id: string; set_code: string }[]

  const counts = await Promise.all(
    setRows.map(async (set) => {
      let query = db.from('questions').select('marks').eq('set_id', set.id)
      if (!preview) query = query.eq('status', 'published')
      const { data } = await query
      const rows = (data ?? []) as { marks: number | string }[]
      return { setId: set.id, questions: rows.length, marks: rows.reduce((sum, row) => sum + Number(row.marks), 0) }
    }),
  )
  const countOf = new Map(counts.map((count) => [count.setId, count]))

  const subjectIds = paperRows.flatMap((paper) => (paper.subject ? [paper.subject.id] : []))
  const { data: weeks } = await db.from('course_weeks').select('subject_id, week_no, topic').in('subject_id', subjectIds)
  const topicOf = new Map(((weeks ?? []) as { subject_id: string; week_no: number; topic: string }[]).map((week) => [`${week.subject_id}:${week.week_no}`, week.topic]))

  const result: WeekSubject[] = []
  for (const paper of paperRows) {
    if (!paper.subject) continue
    const entries: WeekEntry[] = []
    for (const set of setRows.filter((row) => row.paper_id === paper.id)) {
      const weekNo = weekOf(set.set_code)
      const count = countOf.get(set.id)
      if (!weekNo || !count || count.questions === 0) continue
      entries.push({ weekNo, topic: topicOf.get(`${paper.subject.id}:${weekNo}`) ?? `Week ${weekNo}`, setId: set.id, questions: count.questions, marks: count.marks })
    }
    if (entries.length) result.push({ subject: paper.subject, weeks: entries.sort((a, b) => a.weekNo - b.weekNo) })
  }
  return result.sort((a, b) => a.subject.name.localeCompare(b.subject.name))
}

const readShared = unstable_cache(() => readWeekwise(false), ['qp-shared', 'weekwise'], { tags: [TAG.catalogue], revalidate: 60 * 60 })

/** Every course that has at least one published week, with those weeks. */
export async function getWeekwise(): Promise<WeekSubject[]> {
  return PREVIEW() ? readWeekwise(true) : readShared()
}

export async function getWeekwiseSubject(slug: string): Promise<WeekSubject | null> {
  return (await getWeekwise()).find((entry) => entry.subject.slug === slug) ?? null
}

export interface WeekReader {
  subject: SubjectRow
  week: WeekEntry
  allWeeks: WeekEntry[]
  questions: QuestionWithOptions[]
}

/** One week with its questions, answers included (the page decides how much of that anyone sees). */
export async function getWeekReader(slug: string, weekNo: number): Promise<WeekReader | null> {
  const entry = await getWeekwiseSubject(slug)
  const week = entry?.weeks.find((item) => item.weekNo === weekNo)
  if (!entry || !week) return null

  const read = async (preview: boolean) => {
    let query = contentClient()
      .from('questions')
      .select('*, options:question_options(id, question_id, label, content, is_correct, sort_order)')
      .eq('set_id', week.setId)
      .order('number')
    if (!preview) query = query.eq('status', 'published')
    const { data } = await query
    return (data ?? []) as unknown[]
  }
  const rows = PREVIEW() ? await read(true) : await unstable_cache(() => read(false), ['qp-shared', 'weekwise-set', week.setId], { tags: [TAG.catalogue], revalidate: 60 * 60 })()

  type Raw = Omit<QuestionWithOptions, 'body' | 'options'> & {
    body: unknown
    options: { id: string; question_id: string; label: string; content: unknown; is_correct?: boolean; sort_order: number }[] | null
  }
  const questions = (rows as Raw[]).map(
    (question) =>
      ({
        ...question,
        body: parseBlocks(question.body),
        options: (question.options ?? [])
          .slice()
          .sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label))
          .map((option) => ({ ...option, content: parseBlocks(option.content), is_correct: option.is_correct ?? false })),
      }) as unknown as QuestionWithOptions,
  )
  return { subject: entry.subject, week, allWeeks: entry.weeks, questions }
}

/** Addresses of the section. */
export const weekwisePaths = {
  index: '/weekwise',
  hub: (slug: string) => `/weekwise/${slug}`,
  week: (slug: string, weekNo: number) => `/weekwise/${slug}/week-${weekNo}`,
}

/** "week-3" → 3 */
export function weekFromParam(param: string): number | null {
  const match = /^week-(\d{1,2})$/.exec(param)
  return match ? Number(match[1]) : null
}

export const weekwiseTitles = {
  hubHeading: (subject: SubjectRow) => `${shortName(subject)} week-wise important questions`,
  weekHeading: (subject: SubjectRow, weekNo: number) => `${shortName(subject)} week ${weekNo} important questions`,
  indexHeading: 'Week-wise important questions for IITM BS courses',
}
