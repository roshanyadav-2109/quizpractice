import 'server-only'
import { contentClient } from '@/lib/supabase/content'
import type { PaperEntry } from './catalogue'

/**
 * The numbers behind a subject's paper guide (/pyq/<subject>/guide): how its papers are made up, worked out from the
 * papers themselves. Only counts leave this file — a question's type, its marks and whether it takes marks off a wrong
 * answer — never a question's text or answer, so the guide shows nothing a paper keeps behind its sign-in.
 */

export type QuestionKind = 'mcq' | 'msq' | 'numerical' | 'programming' | 'subjective'

export const KIND_NAMES: Record<QuestionKind, string> = {
  mcq: 'Single choice (MCQ)',
  msq: 'Multiple choice (MSQ)',
  numerical: 'Numerical answer',
  programming: 'Programming',
  subjective: 'Written answer',
}

export const KIND_ORDER: QuestionKind[] = ['mcq', 'msq', 'numerical', 'programming', 'subjective']

export interface PaperProfile {
  questions: number
  kinds: Record<QuestionKind, number>
  /** Questions that take marks off for a wrong answer. */
  negative: number
  /** How many questions carry each mark value, e.g. { 1: 10, 2: 6 }. */
  marks: Map<number, number>
}

function empty(): PaperProfile {
  return { questions: 0, kinds: { mcq: 0, msq: 0, numerical: 0, programming: 0, subjective: 0 }, negative: 0, marks: new Map() }
}

/** One profile per exam (keyed by the exam type's id) and one for the whole subject, from its published questions. */
export async function subjectProfile(papers: PaperEntry[]): Promise<{ byExam: Map<string, PaperProfile>; all: PaperProfile }> {
  const examOf = new Map(papers.map((paper) => [paper.setId, paper.examType.id]))
  const byExam = new Map<string, PaperProfile>()
  const all = empty()
  const ids = [...examOf.keys()]

  // The API answers at most 1,000 rows at a time: papers in groups of 50, each group read a page at a time.
  const rows: { set_id: string; type: QuestionKind; marks: number | string | null; negative_marks: number | string | null }[] = []
  for (let start = 0; start < ids.length; start += 50) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await contentClient()
        .from('questions')
        .select('id, set_id, type, marks, negative_marks')
        .in('set_id', ids.slice(start, start + 50))
        .eq('status', 'published')
        .order('id')
        .range(from, from + 999)
      if (error) throw new Error(`subject guide: ${error.message}`)
      rows.push(...((data ?? []) as typeof rows))
      if (!data || data.length < 1000) break
    }
  }
  {
    for (const row of rows) {
      const exam = examOf.get(row.set_id)
      if (!exam) continue
      const profile = byExam.get(exam) ?? empty()
      byExam.set(exam, profile)
      for (const target of [profile, all]) {
        target.questions += 1
        if (row.type in target.kinds) target.kinds[row.type] += 1
        if (Number(row.negative_marks ?? 0) > 0) target.negative += 1
        const marks = Number(row.marks ?? 0)
        if (marks > 0) target.marks.set(marks, (target.marks.get(marks) ?? 0) + 1)
      }
    }
  }
  return { byExam, all }
}

/** "62% MCQ, 25% MSQ, 13% numerical": the kinds that make up at least 1% of a profile, largest first. */
export function kindMix(profile: PaperProfile): string {
  if (profile.questions === 0) return '—'
  const short: Record<QuestionKind, string> = { mcq: 'MCQ', msq: 'MSQ', numerical: 'numerical', programming: 'programming', subjective: 'written' }
  return KIND_ORDER.map((kind) => ({ kind, share: profile.kinds[kind] / profile.questions }))
    .filter((entry) => entry.share >= 0.01)
    .sort((a, b) => b.share - a.share)
    .map((entry) => `${Math.round(entry.share * 100)}% ${short[entry.kind]}`)
    .join(', ')
}

/** The mark values most questions carry, commonest first: "1 or 2 marks". */
export function commonMarks(profile: PaperProfile, top = 3): string {
  const values = [...profile.marks.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, top).map(([value]) => value)
  if (values.length === 0) return '—'
  const sorted = values.sort((a, b) => a - b).map((value) => (Number.isInteger(value) ? String(value) : value.toFixed(1)))
  const text = sorted.length === 1 ? sorted[0] : `${sorted.slice(0, -1).join(', ')} or ${sorted.at(-1)}`
  return `${text} ${sorted.length === 1 && sorted[0] === '1' ? 'mark' : 'marks'}`
}

/** The middle value of a list, rounded: a typical paper's questions, marks or minutes. */
export function typical(values: number[]): number | null {
  const list = values.filter((value) => value > 0).sort((a, b) => a - b)
  if (list.length === 0) return null
  const mid = Math.floor(list.length / 2)
  return Math.round(list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2)
}
