import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { getSetContext } from '@/lib/queries'
import { TAG, refresh } from '@/lib/cache'
import { parseBlocks, type Block } from '@/lib/blocks/schema'
import type { ModerationStatus, QuestionWithOptions, SolutionKind } from '@/types/db'

/**
 * Linking the same question across sets (0074). A picture-only question never shares explanations through its
 * fingerprint, so its educators link the copies by hand: each linked question gets its own copy of the chosen
 * explanations, and the copies follow each other while linked. The database checks who may link what
 * (can_teach_question on every question touched); this turns its answers into what the studio shows.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface LinkSolution {
  id: string
  kind: SolutionKind
  body: Block[]
  videoUrl: string | null
  authorName: string | null
  status: ModerationStatus
  submittedAt: string | null
}

export interface LinkQuestion {
  questionId: string
  setId: string
  setCode: string
  number: number
  linked: boolean
  sameAnswer: boolean
  /** The question with its answer key, to compare pictures; null when its paper cannot be read. */
  question: QuestionWithOptions | null
  solutions: LinkSolution[]
}

export interface LinkView {
  own: LinkSolution[]
  linked: LinkQuestion[]
  candidates: LinkQuestion[]
}

export type LinkViewResult = { ok: true; view: LinkView } | { ok: false; error: string }

interface CandidateRaw {
  question_id: string
  set_id: string
  set_code: string
  number: number
  linked: boolean
  same_answer: boolean
  explained: number
  videos: number
}

interface SolutionRaw {
  question_id: string
  id: string
  kind: SolutionKind
  body: unknown
  video_url: string | null
  author_name: string | null
  status: ModerationStatus
  submitted_at: string | null
}

/** A database refusal, as a sentence. The RPCs raise their own words for the cases an educator can meet. */
function explain(error: { code?: string; message: string }): string {
  if (error.code === '42501' || error.code === '22023') return error.message
  return 'That could not be done. Try again in a moment.'
}

/** The questions linked to this one, and likely copies of it in other sets, each with its explanations. */
export async function loadLinks(questionId: string): Promise<LinkViewResult> {
  if (!UUID.test(questionId)) return { ok: false, error: 'That request was not understood.' }
  const supabase = await createClient()

  const { data, error } = await supabase.rpc('question_link_candidates', { qid: questionId })
  if (error) return { ok: false, error: explain(error) }
  const rows = (data ?? []) as CandidateRaw[]

  // Explanations of this question, the linked ones and the candidates that have any (the RPC takes 20 at most).
  const withSolutions = [questionId, ...rows.filter((row) => row.linked || row.explained > 0).map((row) => row.question_id)].slice(0, 20)
  const { data: solutionData, error: solutionError } = await supabase.rpc('question_link_solutions', { qids: withSolutions })
  if (solutionError) return { ok: false, error: explain(solutionError) }
  const solutions = new Map<string, LinkSolution[]>()
  for (const row of (solutionData ?? []) as SolutionRaw[]) {
    const list = solutions.get(row.question_id) ?? []
    list.push({
      id: row.id,
      kind: row.kind,
      body: parseBlocks(row.body),
      videoUrl: row.video_url,
      authorName: row.author_name,
      status: row.status,
      submittedAt: row.submitted_at,
    })
    solutions.set(row.question_id, list)
  }

  // The questions themselves, from their sets (cached for published papers), so the educator can compare pictures.
  const sets = Array.from(new Set(rows.map((row) => row.set_id)))
  const contexts = await Promise.all(sets.map((setId) => getSetContext(setId, { includeAnswers: true }).catch(() => null)))
  const byId = new Map<string, QuestionWithOptions>()
  for (const context of contexts) for (const question of context?.questions ?? []) byId.set(question.id, question)

  const all: LinkQuestion[] = rows.map((row) => ({
    questionId: row.question_id,
    setId: row.set_id,
    setCode: row.set_code,
    number: row.number,
    linked: row.linked,
    sameAnswer: row.same_answer,
    question: byId.get(row.question_id) ?? null,
    solutions: solutions.get(row.question_id) ?? [],
  }))

  return {
    ok: true,
    view: {
      own: solutions.get(questionId) ?? [],
      linked: all.filter((row) => row.linked),
      candidates: all.filter((row) => !row.linked),
    },
  }
}

/**
 * Links `others` with `questionId`; `sourceId` (one of them) is the question whose explanations go to all.
 * Returns how many copies were made.
 */
export async function linkQuestions(
  questionId: string,
  others: string[],
  sourceId: string,
): Promise<{ ok: true; made: number } | { ok: false; error: string }> {
  const ids = Array.from(new Set(others)).filter((id) => id !== questionId)
  if (!UUID.test(questionId) || !UUID.test(sourceId) || !ids.length || ids.length > 19 || !ids.every((id) => UUID.test(id))) {
    return { ok: false, error: 'That request was not understood.' }
  }
  if (sourceId !== questionId && !ids.includes(sourceId)) return { ok: false, error: 'That request was not understood.' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('link_questions', {
    p_source: sourceId,
    p_questions: [questionId, ...ids].filter((id) => id !== sourceId),
  })
  if (error) return { ok: false, error: explain(error) }
  refresh(TAG.solutions)
  return { ok: true, made: typeof data === 'number' ? data : 0 }
}

/** Takes the question out of its link set: its copies stay as its own (`keep`), or go. */
export async function unlinkQuestion(questionId: string, keep: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!UUID.test(questionId) || typeof keep !== 'boolean') return { ok: false, error: 'That request was not understood.' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('unlink_question', { qid: questionId, p_keep: keep })
  if (error) return { ok: false, error: explain(error) }
  refresh(TAG.solutions)
  return { ok: true }
}
