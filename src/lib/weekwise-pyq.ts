import { unstable_cache } from 'next/cache'
import { contentClient } from '@/lib/supabase/content'
import { parseBlocks } from '@/lib/blocks/schema'
import { TAG } from '@/lib/cache'
import type { QuestionWithOptions, Subject } from '@/types/db'

/**
 * Week-wise PYQ: a course's real past-paper questions, grouped by the week of the syllabus they test.
 *
 * The tags are in question_weeks (0061, 0084). Only a confirmed tag shows here: a suggestion that nobody has checked
 * stays with staff. A question appears under exactly one week.
 *
 * The list is read once per course (light rows only), kept for an hour, and filtered in memory: exam, week, year and
 * type narrow it step by step, and each choice shows how many questions it leaves.
 */
type SubjectRow = Pick<Subject, 'id' | 'name' | 'slug' | 'code' | 'aliases'> & { short_name?: string | null }

export interface PyqRow {
  questionId: string
  setId: string
  number: number
  marks: number
  type: string
  weekNo: number
  examSlug: string
  examName: string
  year: number | null
  paperTitle: string
}

export interface PyqFilters {
  exam?: string
  week?: number
  year?: number
  type?: string
}

export interface PyqData {
  subject: SubjectRow
  weeks: { weekNo: number; topic: string }[]
  rows: PyqRow[]
}

const EXAM_ORDER = ['qualifier', 'quiz-1', 'quiz-2', 'end-term']

/** Foundation exams in the order students meet them; anything else (a diploma qualifier, a curated list) after them. */
export function examRank(slug: string): number {
  const index = EXAM_ORDER.indexOf(slug)
  return index === -1 ? EXAM_ORDER.length : index
}

async function readPyq(slug: string): Promise<PyqData | null> {
  const db = contentClient()
  const { data: subject } = await db.from('subjects').select('id, name, slug, code, aliases, short_name').eq('slug', slug).maybeSingle<SubjectRow>()
  if (!subject) return null

  const { data: weekRows } = await db.from('course_weeks').select('week_no, topic').eq('subject_id', subject.id).order('week_no')
  const weeks = ((weekRows ?? []) as { week_no: number; topic: string }[]).map((week) => ({ weekNo: week.week_no, topic: week.topic }))
  if (!weeks.length) return null

  type Raw = {
    question_id: string
    course_week: { week_no: number }
    question: {
      id: string
      number: number
      marks: number | string
      type: string
      set_id: string
      set: { paper: { title: string; year: number | null; exam: { slug: string; name: string } } }
    }
  }
  const rows: PyqRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('question_weeks')
      .select(
        'question_id, course_week:course_weeks!inner(week_no, subject_id), question:questions!inner(id, number, marks, type, set_id, status, set:question_sets!inner(paper:question_papers!inner(title, year, status, exam:exam_types!inner(slug, name))))',
      )
      .eq('status', 'confirmed')
      .eq('course_week.subject_id', subject.id)
      .eq('question.status', 'published')
      .eq('question.set.paper.status', 'published')
      .neq('question.set.paper.exam.slug', 'weekwise-practice')
      .order('question_id')
      .range(from, from + 999)
    if (error) throw new Error(`week-wise PYQ failed: ${error.message}`)
    const page = (data ?? []) as unknown as Raw[]
    for (const row of page) {
      const paper = row.question.set.paper
      rows.push({
        questionId: row.question.id,
        setId: row.question.set_id,
        number: row.question.number,
        marks: Number(row.question.marks),
        type: row.question.type,
        weekNo: row.course_week.week_no,
        examSlug: paper.exam.slug,
        examName: paper.exam.name,
        year: paper.year,
        paperTitle: paper.title || `${paper.exam.name}${paper.year ? ' ' + paper.year : ''}`,
      })
    }
    if (page.length < 1000) break
  }
  if (!rows.length) return null
  return { subject, weeks, rows }
}

const readShared = unstable_cache((slug: string) => readPyq(slug), ['qp-shared', 'weekwise-pyq'], { tags: [TAG.catalogue], revalidate: 60 * 60 })

export async function getPyq(slug: string): Promise<PyqData | null> {
  return readShared(slug)
}

export interface Facet<T> {
  value: T
  label: string
  n: number
}

export interface PyqView {
  total: number
  exams: Facet<string>[]
  weeks: Facet<number>[]
  years: Facet<number>[]
  types: Facet<string>[]
  list: PyqRow[]
}

const matches = (row: PyqRow, f: PyqFilters, skip?: keyof PyqFilters) =>
  (skip === 'exam' || !f.exam || row.examSlug === f.exam) &&
  (skip === 'week' || !f.week || row.weekNo === f.week) &&
  (skip === 'year' || !f.year || row.year === f.year) &&
  (skip === 'type' || !f.type || row.type === f.type)

const TYPE_LABEL: Record<string, string> = { mcq: 'MCQ', msq: 'MSQ', numerical: 'Numerical', nat: 'Numerical', subjective: 'Subjective', code: 'Code' }

/** The questions that fit the filters, newest paper first, and for each filter the choices with how many questions each leaves. */
export function viewOf(data: PyqData, f: PyqFilters): PyqView {
  const count = <T,>(skip: keyof PyqFilters, key: (row: PyqRow) => T | null, label: (value: T, row: PyqRow) => string) => {
    const seen = new Map<T, Facet<T>>()
    for (const row of data.rows) {
      if (!matches(row, f, skip)) continue
      const value = key(row)
      if (value === null) continue
      const entry = seen.get(value)
      if (entry) entry.n += 1
      else seen.set(value, { value, label: label(value, row), n: 1 })
    }
    return [...seen.values()]
  }
  const exams = count('exam', (row) => row.examSlug, (_, row) => row.examName).sort((a, b) => examRank(a.value) - examRank(b.value) || a.label.localeCompare(b.label))
  const weeks = count('week', (row) => row.weekNo, (value) => `Week ${value}`).sort((a, b) => a.value - b.value)
  const years = count('year', (row) => row.year, (value) => String(value)).sort((a, b) => b.value - a.value)
  const types = count('type', (row) => row.type, (value) => TYPE_LABEL[value] ?? value).sort((a, b) => b.n - a.n)
  const list = data.rows
    .filter((row) => matches(row, f))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || examRank(a.examSlug) - examRank(b.examSlug) || (a.paperTitle ?? "").localeCompare(b.paperTitle ?? "") || a.number - b.number)
  return { total: list.length, exams, weeks, years, types, list }
}

/** The full questions (options included) for one page of the list. */
export async function getPyqQuestions(ids: string[]): Promise<Map<string, QuestionWithOptions>> {
  if (!ids.length) return new Map()
  const { data } = await contentClient().from('questions').select('*, options:question_options(id, question_id, label, content, is_correct, sort_order)').in('id', ids)
  type Raw = Omit<QuestionWithOptions, 'body' | 'options'> & {
    body: unknown
    options: { id: string; question_id: string; label: string; content: unknown; is_correct?: boolean; sort_order: number }[] | null
  }
  return new Map(
    ((data ?? []) as Raw[]).map((question) => [
      question.id,
      {
        ...question,
        body: parseBlocks(question.body),
        options: (question.options ?? [])
          .slice()
          .sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label))
          .map((option) => ({ ...option, content: parseBlocks(option.content), is_correct: option.is_correct ?? false })),
      } as unknown as QuestionWithOptions,
    ]),
  )
}

export const pyqPath = (slug: string, f: PyqFilters & { page?: number } = {}) => {
  const query = new URLSearchParams()
  if (f.exam) query.set('exam', f.exam)
  if (f.week) query.set('week', String(f.week))
  if (f.year) query.set('year', String(f.year))
  if (f.type) query.set('type', f.type)
  if (f.page && f.page > 1) query.set('page', String(f.page))
  const text = query.toString()
  return `/weekwise/${slug}/past-papers${text ? `?${text}` : ''}`
}

export interface PyqCourse {
  subject: { id: string; name: string; slug: string }
  weeks: number[]
}

async function readPyqCourses(): Promise<PyqCourse[]> {
  const { data, error } = await contentClient().rpc('pyq_week_list')
  if (error) throw new Error(`week-wise PYQ courses failed: ${error.message}`)
  const seen = new Map<string, { subject: PyqCourse['subject']; weeks: number[] }>()
  for (const row of (data ?? []) as { subject_id: string; subject_name: string; subject_slug: string; week_no: number }[]) {
    const entry = seen.get(row.subject_slug) ?? { subject: { id: row.subject_id, name: row.subject_name, slug: row.subject_slug }, weeks: [] }
    entry.weeks.push(row.week_no)
    seen.set(row.subject_slug, entry)
  }
  return [...seen.values()].map((entry) => ({ subject: entry.subject, weeks: entry.weeks.sort((x, y) => x - y) })).sort((x, y) => x.subject.name.localeCompare(y.subject.name))
}

const readPyqCoursesShared = unstable_cache(readPyqCourses, ['qp-shared', 'weekwise-pyq-courses'], { tags: [TAG.catalogue], revalidate: 60 * 60 })

/** Every course that has past paper questions tagged to a week, with the weeks that have some. */
export async function getPyqCourses(): Promise<PyqCourse[]> {
  return readPyqCoursesShared()
}

/** For each course, the weeks that have at least one past paper question: what the menu lists under "Week-wise PYQ". */
export async function getPyqWeeks(): Promise<Map<string, number[]>> {
  return new Map((await getPyqCourses()).map((course) => [course.subject.slug, course.weeks]))
}

export const pyqIndexPath = '/weekwise/past-papers'
