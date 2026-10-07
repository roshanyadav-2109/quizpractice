import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { getSetContext } from '@/lib/queries'
import { watermark } from '@/lib/watermark'
import { isSupabaseConfigured } from '@/lib/env'
import { SetupNotice } from '@/components/site/SetupNotice'
import { gradeQuestion } from '@/lib/scoring'
import { ExamRunner } from '@/components/exam/ExamRunner'
import { getCodeSections, getCodeSpecs } from '@/lib/code/queries'
import { formatSession } from '@/lib/format'
import { termOf, termOnlyDate } from '@/lib/terms'
import type { AnswerResponse, AttemptAnswerRow, AttemptRow } from '@/types/db'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Review the paper', robots: { index: false } }

type Params = Promise<{ attemptId: string }>
type SearchParams = Promise<{ q?: string }>

/**
 * A submitted paper read back on the learning-mode screen, one question at a
 * time: the answers the student gave marked against the key, the marks they
 * were given, and each solution.
 */
export default async function ReviewPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  if (!isSupabaseConfigured) return <SetupNotice />

  const { attemptId } = await params
  const { q } = await searchParams
  const supabase = await createClient()

  const [{ data: attempt }, { data: answers }] = await Promise.all([
    supabase.from('attempts').select('*').eq('id', attemptId).maybeSingle<AttemptRow>(),
    supabase.from('attempt_answers').select('*').eq('attempt_id', attemptId).returns<AttemptAnswerRow[]>(),
  ])
  // RLS restricts attempts to their owner: anyone else gets a 404.
  if (!attempt || !attempt.submitted_at) notFound()

  const context = await getSetContext(attempt.set_id, { includeAnswers: true })
  if (!context) notFound()

  const questions = watermark(context.questions, attempt.user_id)
  const answerBy = new Map((answers ?? []).map((answer) => [answer.question_id, answer]))

  const responses: Record<string, AnswerResponse> = {}
  const results = questions.map((question) => {
    const answer = answerBy.get(question.id)
    const response = (answer?.response ?? null) as AnswerResponse | null
    if (response) responses[question.id] = response
    // Graded again only to mark the options; the verdict and marks are the ones stored at submit.
    const result = gradeQuestion(question, response)
    if (answer && answer.is_correct !== null) {
      const marks = Number(answer.marks_awarded ?? 0)
      result.isCorrect = answer.is_correct
      result.marksAwarded = marks
      result.partial = !answer.is_correct && marks > 0
    }
    return result
  })

  const codeIds = questions.filter((question) => question.type === 'programming').map((question) => question.id)
  const [codeSpecs, codeSections] = await Promise.all([
    getCodeSpecs(attempt.set_id, codeIds),
    codeIds.length ? getCodeSections(attempt.set_id) : [],
  ])

  const totalMarks = questions.reduce((sum, question) => sum + Number(question.marks), 0)

  return (
    <ExamRunner
      setId={attempt.set_id}
      mode="learning"
      questions={questions}
      codeSpecs={codeSpecs}
      codeSections={codeSections}
      isSignedIn
      startAt={q ? Number(q) : undefined}
      attempt={{
        id: attempt.id,
        responses,
        score: Number(attempt.score ?? 0),
        maxScore: Number(attempt.max_score ?? totalMarks),
        results,
      }}
      meta={{
        examTypeName: context.examType.name,
        subjectName: context.subject.name,
        subjectSlug: context.subject.slug,
        termLabel: termOf(context.paper.session_date ?? termOnlyDate(context.paper.term))?.label ?? null,
        sessionLabel: context.paper.session_date || !context.paper.term ? formatSession(context.paper.session_date) : '',
        setCode: context.set.set_code,
        totalMarks: Number(context.paper.total_marks ?? totalMarks),
        durationMinutes: context.paper.duration_minutes ?? context.examType.default_duration_minutes,
      }}
    />
  )
}
