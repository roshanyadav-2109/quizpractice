import { unstable_cache } from 'next/cache'
import { contentClient } from '@/lib/supabase/content'
import { parseBlocks } from '@/lib/blocks/schema'
import { TAG } from '@/lib/cache'
import { shortName } from '@/lib/seo/names'
import type { QuestionWithOptions, Subject } from '@/types/db'

/**
 * The Important questions section: for each course, the questions most worth practising before each exam (Quiz 1 first,
 * Quiz 2 and End Term later), in one list per exam. They stand on their own: no link to a week or to a past paper.
 *
 * Each course has one paper under the "Important questions" exam type (never listed as an exam), and each exam is one set
 * of it, named by the exam: set code `qualifier`, `quiz-1`, `quiz-2`, `end-term`. A Qualifier course's Qualifier list holds
 * the same questions as its Quiz 1 list (the Qualifier covers what Quiz 1 covers), so each level's menu names its own exam. Nothing shows until that paper and its questions
 * are published.
 *
 * IMPORTANT_PREVIEW_DRAFTS=1 shows drafts too. It is for a developer's own machine and is never set in production.
 */
const EXAM_SLUG = 'important-questions'
const PREVIEW = () => process.env.IMPORTANT_PREVIEW_DRAFTS === '1'

/** The exams a course can have important questions for, in the order they are sat. */
export const IMPORTANT_EXAMS = [
  { code: 'qualifier', name: 'Qualifier' },
  { code: 'quiz-1', name: 'Quiz 1' },
  { code: 'quiz-2', name: 'Quiz 2' },
  { code: 'end-term', name: 'End Term' },
] as const

export type ImportantExamCode = (typeof IMPORTANT_EXAMS)[number]['code']

type SubjectRow = Pick<Subject, 'id' | 'name' | 'slug' | 'code' | 'aliases'> & { short_name?: string | null }

export interface ImportantEntry {
  exam: ImportantExamCode
  examName: string
  setId: string
  questions: number
}

export interface ImportantSubject {
  subject: SubjectRow
  exams: ImportantEntry[]
}

async function readImportant(preview: boolean): Promise<ImportantSubject[]> {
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
      let query = db.from('questions').select('id', { count: 'exact', head: true }).eq('set_id', set.id)
      if (!preview) query = query.eq('status', 'published')
      const { count } = await query
      return [set.id, count ?? 0] as const
    }),
  )
  const countOf = new Map(counts)

  const result: ImportantSubject[] = []
  for (const paper of paperRows) {
    if (!paper.subject) continue
    const exams: ImportantEntry[] = []
    for (const exam of IMPORTANT_EXAMS) {
      const set = setRows.find((row) => row.paper_id === paper.id && row.set_code === exam.code)
      const questions = set ? (countOf.get(set.id) ?? 0) : 0
      if (set && questions > 0) exams.push({ exam: exam.code, examName: exam.name, setId: set.id, questions })
    }
    if (exams.length) result.push({ subject: paper.subject, exams })
  }
  return result.sort((a, b) => a.subject.name.localeCompare(b.subject.name))
}

const readShared = unstable_cache(() => readImportant(false), ['qp-shared', 'important'], { tags: [TAG.catalogue], revalidate: 60 * 60 })

/** Every course with important questions for at least one exam. */
export async function getImportant(): Promise<ImportantSubject[]> {
  return PREVIEW() ? readImportant(true) : readShared()
}

export async function getImportantSubject(slug: string): Promise<ImportantSubject | null> {
  return (await getImportant()).find((entry) => entry.subject.slug === slug) ?? null
}

export interface ImportantReader {
  subject: SubjectRow
  entry: ImportantEntry
  questions: QuestionWithOptions[]
}

/** One exam's important questions, answers included (the page decides how much of that anyone sees). */
export async function getImportantReader(slug: string, exam: string): Promise<ImportantReader | null> {
  const course = await getImportantSubject(slug)
  const entry = course?.exams.find((item) => item.exam === exam)
  if (!course || !entry) return null

  const read = async (preview: boolean) => {
    let query = contentClient()
      .from('questions')
      .select('*, options:question_options(id, question_id, label, content, is_correct, sort_order)')
      .eq('set_id', entry.setId)
      .order('number')
    if (!preview) query = query.eq('status', 'published')
    const { data } = await query
    return (data ?? []) as unknown[]
  }
  const rows = PREVIEW()
    ? await read(true)
    : await unstable_cache(() => read(false), ['qp-shared', 'important-set', entry.setId], { tags: [TAG.catalogue], revalidate: 60 * 60 })()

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
  return { subject: course.subject, entry, questions }
}

/** Addresses of the section. */
export const importantPaths = {
  index: '/important-questions',
  hub: (slug: string) => `/important-questions/${slug}`,
  exam: (slug: string, exam: string) => `/important-questions/${slug}/${exam}`,
}

export const importantTitles = {
  indexHeading: 'Important questions for IITM BS exams',
  hubHeading: (subject: SubjectRow) => `${shortName(subject)} important questions`,
  examHeading: (subject: SubjectRow, examName: string) => `${shortName(subject)} ${examName} important questions`,
}
