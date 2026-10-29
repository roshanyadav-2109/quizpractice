import 'server-only'
import { cache } from 'react'
import { createClient, getCurrentProfile } from '@/lib/supabase/server'
import { getPapersForSubject } from '@/lib/queries'
import { formatSession } from '@/lib/format'
import {
  explanationState,
  toAssignmentSummary,
  toQueueRow,
  type AssignmentSummary,
  type AssignmentSummaryRaw,
  type ExplanationState,
  type QueueFilter,
  type QueueRow,
  type QueueRowRaw,
} from '@/lib/teach/contracts'
import type { ModerationStatus } from '@/types/db'

/**
 * What the teaching desk reads: the teacher's combos and their progress, one
 * subject's queue, and the teacher's own explanations and holds.
 *
 * Everything runs as the signed-in teacher and is deliberately not cached.
 * The desk has a handful of users, each wants to see a save the moment it
 * lands, and every row is small — the queue sends 50 snippets, not questions.
 * The one shared read, a subject's list of papers, comes from the catalogue
 * cache in src/lib/queries.ts like every other page.
 *
 * Which subjects a teacher may see is the database's decision: teacher_queue
 * refuses with 42501 outside the caller's combos, and that refusal becomes
 * NotAssignedError here so the page can answer with its 403 view.
 */

/** Groups per page of the queue. */
export const QUEUE_PAGE_SIZE = 50

/** A queue slower than this is logged: past a second, the desk feels broken. */
const SLOW_QUEUE_MS = 1000

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

/** The subject is not one of the caller's combos (or its branch no longer matches). */
export class NotAssignedError extends Error {
  constructor() {
    super('You are not assigned to this subject.')
    this.name = 'NotAssignedError'
  }
}

function refused(error: { code?: string } | null): boolean {
  return error?.code === '42501'
}

// ---------------------------------------------------------------------------
// Combos
// ---------------------------------------------------------------------------

/** The caller's branch + subject combos with their progress, in catalogue order. Asked once per request. */
export const getMySummary = cache(async function getMySummary(): Promise<AssignmentSummary[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('teacher_subject_summary')
  if (error) {
    // Signed out between the gate and here: nothing is assigned.
    if (refused(error)) return []
    throw new Error(`teacher_subject_summary failed — ${error.message}`)
  }
  return ((data ?? []) as AssignmentSummaryRaw[]).map(toAssignmentSummary)
})

/**
 * Whether the caller may work on this subject today: an admin always, a
 * teacher through a combo whose branch still holds the subject.
 */
export async function canTeachSubject(subjectId: string): Promise<boolean> {
  if (!isUuid(subjectId)) return false
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('can_teach_subject', { p_subject: subjectId })
  if (error) {
    if (refused(error)) return false
    throw new Error(`can_teach_subject failed — ${error.message}`)
  }
  return data === true
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

export interface QueuePage {
  rows: QueueRow[]
  /** Groups matching the filter across every page; 0 when this page is empty. */
  total: number
  page: number
  pageSize: number
}

/**
 * One page of a subject's queue: one row per duplicate group, the newest copy
 * standing for the rest. `page` counts from 1.
 */
export async function getQueue(
  subjectId: string,
  filter: QueueFilter,
  paperId: string | null,
  page: number,
  {
    papers = null,
    sort = 'newest',
  }: {
    /** Only these papers — the exam, year and term filters, resolved to papers. */
    papers?: string[] | null
    sort?: QueueSort
  } = {},
): Promise<QueuePage> {
  const supabase = await createClient()
  const started = Date.now()
  const { data, error } = await supabase.rpc('teacher_queue', {
    p_subject: subjectId,
    p_filter: filter,
    p_paper: paperId,
    p_limit: QUEUE_PAGE_SIZE,
    p_offset: (page - 1) * QUEUE_PAGE_SIZE,
    p_papers: papers,
    p_sort: sort,
  })
  const took = Date.now() - started
  if (took > SLOW_QUEUE_MS) {
    console.warn(`teacher_queue took ${took} ms (subject ${subjectId}, filter ${filter}, page ${page})`)
  }

  if (error) {
    if (refused(error)) throw new NotAssignedError()
    throw new Error(`teacher_queue failed — ${error.message}`)
  }

  const rows = ((data ?? []) as QueueRowRaw[]).map(toQueueRow)
  return { rows, total: rows[0]?.total ?? 0, page, pageSize: QUEUE_PAGE_SIZE }
}

/** How the queue is ordered: newest papers first, oldest first, or most repeated first. */
export type QueueSort = 'newest' | 'oldest' | 'copies'

export const QUEUE_SORTS: { value: QueueSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'copies', label: 'Most repeated' },
]

export function isQueueSort(value: unknown): value is QueueSort {
  return QUEUE_SORTS.some((sort) => sort.value === value)
}

export interface PaperOption {
  id: string
  /** "Quiz 1 · 12 Apr 2026" */
  label: string
  examSlug: string
  examName: string
  examOrder: number
  session_date: string | null
}

/** A subject's published papers, newest sitting first, for the queue's filters. */
export async function getSubjectPapers(subjectId: string): Promise<PaperOption[]> {
  const papers = await getPapersForSubject(subjectId)
  return papers.map((paper) => ({
    id: paper.id,
    label: `${paper.exam_type.name} · ${formatSession(paper.session_date)}`,
    examSlug: paper.exam_type.slug,
    examName: paper.exam_type.name,
    examOrder: paper.exam_type.sort_order,
    session_date: paper.session_date,
  }))
}

export interface ExamProgress {
  examSlug: string
  examName: string
  /** Questions to explain in this exam, counted in groups of copies. */
  groups: number
  explained: number
  withVideo: number
}

/** A subject's progress per exam, in the admin's exam order. */
export async function getExamProgress(subjectId: string): Promise<ExamProgress[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('teacher_exam_progress', { p_subject: subjectId })
  if (error) {
    if (refused(error)) return []
    throw new Error(`teacher_exam_progress failed — ${error.message}`)
  }
  type Raw = { exam_slug: string; exam_name: string; groups: number | string; explained: number | string; with_video: number | string }
  return ((data ?? []) as Raw[]).map((row) => ({
    examSlug: row.exam_slug,
    examName: row.exam_name,
    groups: Number(row.groups),
    explained: Number(row.explained),
    withVideo: Number(row.with_video),
  }))
}

/** One paper as sat (a set) and how far its explanations have got. */
export interface SetProgress {
  setId: string
  paperId: string
  examSlug: string
  examName: string
  sessionDate: string | null
  setCode: string
  /** Questions to explain in this set, counted in groups of copies. */
  groups: number
  explained: number
  withVideo: number
}

/** A set is done when every question in it has a published explanation. */
export function setDone(set: SetProgress): boolean {
  return set.groups > 0 && set.explained >= set.groups
}

/**
 * Papers done, started and left, and how far the work really is. A paper counts as done only when every question in it
 * is, so a paper at 20 of 40 added nothing to "done": the questions are counted too. Each question carries the same
 * share of its paper, so the percentage and the papers' worth below move with every question finished.
 */
export interface PaperCount {
  total: number
  done: number
  /** Some questions explained, not all. */
  started: number
  left: number
  /** Questions to explain (groups of copies) and how many are explained, over all these papers. */
  questions: number
  explained: number
  /** explained / questions, 0 to 100, whole numbers; 100 only when nothing is left. */
  percent: number
  /** Papers of work done, each paper out of 1 (explained / groups): 20 of 40 questions is 0.5. One decimal, rounded down. */
  worth: number
  /** Papers of work left: total - worth, one decimal, rounded up, so worth + worthLeft is the total. */
  worthLeft: number
}

export function countPapers(sets: SetProgress[]): PaperCount {
  const done = sets.filter(setDone).length
  const started = sets.filter((set) => !setDone(set) && set.explained > 0).length
  const questions = sets.reduce((sum, set) => sum + set.groups, 0)
  const explained = sets.reduce((sum, set) => sum + Math.min(set.explained, set.groups), 0)
  const worth = sets.reduce((sum, set) => sum + (set.groups > 0 ? Math.min(set.explained / set.groups, 1) : 0), 0)
  const exact = Math.round(worth * 1e6) / 1e6
  const percent = questions > 0 ? (explained >= questions ? 100 : Math.min(Math.floor((explained / questions) * 100), 99)) : 0
  return { total: sets.length, done, started, left: sets.length - done, questions, explained, percent, worth: Math.floor(exact * 10) / 10, worthLeft: Math.ceil((sets.length - exact) * 10) / 10 }
}

/**
 * A subject's progress set by set, in the admin's exam order, newest sitting
 * first — so the desk can count papers done and left rather than questions.
 * Cached for the request: the sidebar and the page both ask.
 */
export const getSetProgress = cache(async function getSetProgress(subjectId: string): Promise<SetProgress[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('teacher_set_progress', { p_subject: subjectId })
  if (error) {
    if (refused(error)) return []
    throw new Error(`teacher_set_progress failed — ${error.message}`)
  }
  type Raw = {
    set_id: string
    paper_id: string
    exam_slug: string
    exam_name: string
    session_date: string | null
    set_code: string
    groups: number | string
    explained: number | string
    with_video: number | string
  }
  return ((data ?? []) as Raw[]).map((row) => ({
    setId: row.set_id,
    paperId: row.paper_id,
    examSlug: row.exam_slug,
    examName: row.exam_name,
    sessionDate: row.session_date,
    setCode: row.set_code,
    groups: Number(row.groups),
    explained: Number(row.explained),
    withVideo: Number(row.with_video),
  }))
})

// ---------------------------------------------------------------------------
// The teacher's own explanations and holds
// ---------------------------------------------------------------------------

/** Where an explanation's question sits in the catalogue. */
export interface QuestionPlace {
  number: number
  setCode: string
  paperId: string
  sessionDate: string | null
  examName: string
  subjectId: string
  subjectName: string
  subjectSlug: string
}

/** One of the caller's explanations, as the desk lists it. */
export interface MyExplanation {
  id: string
  /** The question it was written for; null once that question was deleted. */
  questionId: string | null
  state: ExplanationState
  reviewNote: string | null
  updatedAt: string
  hasVideo: boolean
  /** Null when the question is gone, or no longer readable by the caller. */
  place: QuestionPlace | null
}

interface MyExplanationRaw {
  id: string
  question_id: string | null
  status: ModerationStatus
  submitted_at: string | null
  review_note: string | null
  updated_at: string
  video_url: string | null
  question: {
    number: number
    set: {
      set_code: string
      paper_id: string
      paper: {
        session_date: string | null
        subject_id: string
        exam_type: { name: string } | null
        subject: { name: string; slug: string } | null
      } | null
    } | null
  } | null
}

// The body is left out on purpose: it can run to 300 kB, and a list needs
// only the state. The FK is named, as every solutions embed should be: the
// table already reaches profiles two ways, and PostgREST refuses to guess
// when a second path appears.
const MINE_SELECT = `
  id, question_id, status, submitted_at, review_note, updated_at, video_url,
  question:questions!solutions_question_id_fkey(
    number,
    set:question_sets(
      set_code, paper_id,
      paper:question_papers(session_date, subject_id, exam_type:exam_types(name), subject:subjects(name, slug))
    )
  )`

function toMyExplanation(raw: MyExplanationRaw): MyExplanation {
  const set = raw.question?.set ?? null
  const paper = set?.paper ?? null
  return {
    id: raw.id,
    questionId: raw.question_id,
    state: explanationState(raw.status, raw.submitted_at),
    reviewNote: raw.review_note,
    updatedAt: raw.updated_at,
    hasVideo: raw.video_url !== null,
    place:
      raw.question && set && paper
        ? {
            number: raw.question.number,
            setCode: set.set_code,
            paperId: set.paper_id,
            sessionDate: paper.session_date,
            examName: paper.exam_type?.name ?? 'Paper',
            subjectId: paper.subject_id,
            subjectName: paper.subject?.name ?? 'Subject',
            subjectSlug: paper.subject?.slug ?? '',
          }
        : null,
  }
}

type MineFilter = 'all' | 'drafts' | 'changes'

async function listMine(which: MineFilter, limit: number): Promise<MyExplanation[]> {
  const profile = await getCurrentProfile()
  if (!profile) return []

  const supabase = await createClient()
  // The desk is for video solutions: a written explanation is neither in progress, sent back nor submitted here.
  let query = supabase
    .from('solutions')
    .select(MINE_SELECT)
    .eq('author_id', profile.id)
    .eq('kind', 'authored')
    .not('video_url', 'is', null)
    .is('copied_from', null)
  if (which === 'drafts') query = query.eq('status', 'pending').is('submitted_at', null)
  if (which === 'changes') query = query.eq('status', 'rejected')

  const { data, error } = await query
    .order('updated_at', { ascending: false })
    .limit(limit)
    .returns<MyExplanationRaw[]>()
  if (error) throw new Error(`my explanations failed — ${error.message}`)
  return (data ?? []).map(toMyExplanation)
}

/** The caller's latest explanations in any state, newest change first. */
export async function getMyRecentExplanations(limit = 10): Promise<MyExplanation[]> {
  return listMine('all', limit)
}

/**
 * The caller's explanations that a reviewer sent back, or an admin took
 * down: rejected, usually with a note saying what to change.
 */
export const getMyNeedingChanges = cache(async function getMyNeedingChanges(): Promise<MyExplanation[]> {
  return listMine('changes', 100)
})

/** A group the caller is holding so no one else records it at the same time. */
export interface MyClaim {
  groupKey: string
  questionId: string
  expiresAt: string
  /** Null when the question is no longer readable by the caller. */
  subjectId: string | null
}

interface MyClaimRaw {
  group_key: string
  question_id: string
  expires_at: string
  question: { set: { paper: { subject_id: string } | null } | null } | null
}

/** The caller's live holds, newest first. */
export async function getMyClaims(): Promise<MyClaim[]> {
  const profile = await getCurrentProfile()
  if (!profile) return []

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('explanation_claims')
    .select(
      'group_key, question_id, expires_at, question:questions(set:question_sets(paper:question_papers(subject_id)))',
    )
    .eq('teacher_id', profile.id)
    .gt('expires_at', new Date().toISOString())
    .order('claimed_at', { ascending: false })
    .limit(100)
    .returns<MyClaimRaw[]>()
  if (error) throw new Error(`my claims failed — ${error.message}`)

  return (data ?? []).map((row) => ({
    groupKey: row.group_key,
    questionId: row.question_id,
    expiresAt: row.expires_at,
    subjectId: row.question?.set?.paper?.subject_id ?? null,
  }))
}

/**
 * Where "Continue" should take the teacher in one subject: work already
 * under way first — a draft, then an explanation sent back for changes, then
 * a question they are holding — and otherwise the first group nobody has
 * started and nobody else is holding. Null when there is nothing left to do.
 */
export async function nextQuestionFor(subjectId: string): Promise<string | null> {
  const [drafts, changes, claims] = await Promise.all([
    listMine('drafts', 100),
    listMine('changes', 100),
    getMyClaims(),
  ])

  const inSubject = (item: MyExplanation) => item.questionId !== null && item.place?.subjectId === subjectId
  const underWay = drafts.find(inSubject) ?? changes.find(inSubject)
  if (underWay?.questionId) return underWay.questionId

  const held = claims.find((claim) => claim.subjectId === subjectId)
  if (held) return held.questionId

  // Holds are advisory, so a held group is skipped rather than refused; the
  // caller's own holds were taken care of above.
  const { rows } = await getQueue(subjectId, 'todo', null, 1)
  return rows.find((row) => !row.claimExpiresAt)?.questionId ?? null
}
