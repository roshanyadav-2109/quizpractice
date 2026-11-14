import Link from 'next/link'
import { paths } from '@/lib/seo/paths'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { getPeerStats, getSetContext } from '@/lib/queries'
import { watermark } from '@/lib/watermark'
import { isSupabaseConfigured } from '@/lib/env'
import { SetupNotice } from '@/components/site/SetupNotice'
import { responseValue, selectedOptionIds } from '@/lib/scoring'
import { analyseQuestion, toAnalysisInput } from '@/lib/analysis'
import { buttonClass } from '@/components/ui/primitives'
import { ArrowRight } from '@/components/ui/icons'
import { ArticleTable } from '@/components/catalogue/SeoArticle'
import {
  ChartCard,
  CompareBars,
  Donut,
  OUTCOME,
  OUTCOME_ORDER,
  TimeChart,
  short,
  type Outcome,
} from '@/components/result/ResultCharts'
import { formatSession } from '@/lib/format'
import type { AttemptAnswerRow, AttemptRow, QuestionWithOptions } from '@/types/db'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Your result', robots: { index: false } }

type Params = Promise<{ attemptId: string }>

const WIDE = 'mx-auto w-full px-4 sm:px-6 lg:px-[4vw]'

const attemptedOn = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

const TYPE_GROUP: Record<QuestionWithOptions['type'], string> = {
  mcq: 'Single correct',
  msq: 'Multiple correct',
  numerical: 'Numerical answer',
  subjective: 'Written answer',
  programming: 'Programming',
}

interface TopperStats {
  topper_percentage: number | null
  topper_accuracy: number | null
  topper_duration_seconds: number | null
  avg_accuracy: number | null
}

/**
 * One attempt, read back as a test-series analysis: the headline figures, you
 * against the topper and the average, where the questions and the time went,
 * then every topic and every question in a table you can jump into.
 */
export default async function ResultPage({ params }: { params: Params }) {
  if (!isSupabaseConfigured) return <SetupNotice />

  const { attemptId } = await params
  // LOCAL PREVIEW ONLY (not committed): read any attempt without signing in.
  const supabase = (process.env.NODE_ENV === 'development' && process.env.LOCAL_RESULT_PREVIEW === '1'
    ? (await import('@/lib/supabase/content')).contentClient()
    : await createClient()) as Awaited<ReturnType<typeof createClient>>

  // The attempt and its answers need only the attempt id, so they come
  // together; the paper and the peer figures follow once the set is known.
  const [{ data: attempt }, { data: answers }] = await Promise.all([
    supabase.from('attempts').select('*').eq('id', attemptId).maybeSingle<AttemptRow>(),
    supabase.from('attempt_answers').select('*').eq('attempt_id', attemptId).returns<AttemptAnswerRow[]>(),
  ])

  // RLS restricts attempts to their owner, so a missing row means it does not
  // exist or is not yours — both a 404 from the viewer's side.
  if (!attempt) notFound()

  const [context, peer, topperResult] = await Promise.all([
    getSetContext(attempt.set_id, { includeAnswers: true }),
    getPeerStats(attempt.set_id),
    supabase.rpc('set_topper_stats', { target_set: attempt.set_id }),
  ])
  if (!context) notFound()
  const topper = ((topperResult.data as TopperStats[] | null) ?? [])[0] ?? null

  const { subject, examType, paper, set } = context
  // The whole paper, answers and all, as the student sat it — carrying their
  // account's invisible mark, like every full paper (src/lib/watermark.ts).
  const questions = watermark(context.questions, attempt.user_id)
  const answerBy = new Map((answers ?? []).map((answer) => [answer.question_id, answer]))

  const analysed = questions.map((question) =>
    analyseQuestion(toAnalysisInput(question, answerBy.get(question.id) ?? null, peer.questions.get(question.id))),
  )

  const score = Number(attempt.score ?? 0)
  const maxScore = Number(attempt.max_score ?? 0)
  const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0
  const duration = attempt.duration_seconds ?? null

  const outcomes: Outcome[] = analysed.map((q) =>
    !q.answered ? 'skipped' : !q.autoMarked ? 'unmarked' : q.partial ? 'partial' : q.isCorrect ? 'correct' : 'incorrect',
  )
  const counts: Record<Outcome, number> = { correct: 0, partial: 0, incorrect: 0, skipped: 0, unmarked: 0 }
  const timeOn: Record<Outcome, number> = { correct: 0, partial: 0, incorrect: 0, skipped: 0, unmarked: 0 }
  outcomes.forEach((outcome, i) => {
    counts[outcome] += 1
    timeOn[outcome] += analysed[i].timeSpentSeconds ?? 0
  })
  const answered = questions.length - counts.skipped
  const accuracy = answered > 0 ? Math.round((counts.correct / answered) * 100) : 0

  const completed = questions.length ? Math.round((answered / questions.length) * 100) : 0
  let gained = 0
  let lost = 0
  let skippedMarks = 0
  questions.forEach((question, i) => {
    const awarded = Number(answerBy.get(question.id)?.marks_awarded ?? 0)
    if (awarded > 0) gained += awarded
    else if (awarded < 0) lost -= awarded
    if (outcomes[i] === 'skipped') skippedMarks += Number(question.marks)
  })

  // Others' figures only mean something once someone else has sat the paper.
  const others = peer.set && peer.set.attempt_count > 1 ? peer.set : null
  const percentile =
    others?.your_rank != null ? Math.round(((others.attempt_count - others.your_rank) / others.attempt_count) * 100) : null
  const best = others ? topper : null

  // Topic-wise: every auto-marked question, by topic — or by question type
  // when the paper has no topics tagged, so the table is never empty.
  const useTopics = questions.some((q) => q.topics.length > 0)
  const topics = new Map<string, { questions: number; correct: number; wrong: number; skipped: number; marks: number; earned: number }>()
  questions.forEach((question, i) => {
    if (question.type === 'subjective') return
    const groups = useTopics ? question.topics : [TYPE_GROUP[question.type]]
    for (const group of groups.length ? groups : ['Untagged']) {
      const entry = topics.get(group) ?? { questions: 0, correct: 0, wrong: 0, skipped: 0, marks: 0, earned: 0 }
      entry.questions += 1
      if (outcomes[i] === 'correct') entry.correct += 1
      else if (outcomes[i] === 'skipped') entry.skipped += 1
      else entry.wrong += 1
      entry.marks += Number(question.marks)
      entry.earned += Number(answerBy.get(question.id)?.marks_awarded ?? 0)
      topics.set(group, entry)
    }
  })
  const topicRows = [...topics.entries()].map(([group, entry]) => ({ group, ...entry }))

  const outcomeParts = OUTCOME_ORDER.filter((key) => counts[key] > 0 || key === 'correct' || key === 'incorrect' || key === 'skipped')

  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-surface">
      <div className={`${WIDE} py-8 lg:py-12`}>
        <Link
          href={paths.subject(subject.slug)}
          className="inline-flex items-center gap-1.5 text-ui text-ink-muted hover:text-ink"
        >
          <ArrowRight size={16} aria-hidden="true" className="rotate-180" />
          Back
        </Link>

        {/* The paper: what it was, when it was sat, and the two ways on. */}
        <section className="mt-5 rounded-[6px] bg-accent-soft px-5 py-6 sm:px-8 sm:py-7">
          <h1 className="text-[1.375rem] leading-snug font-medium text-ink sm:text-[1.625rem]">
            {subject.name} {examType.name}
            <span className="font-normal text-ink-muted">
              , {formatSession(paper.session_date)}, Set {set.set_code}
            </span>
          </h1>
          <p className="mt-2.5 flex flex-wrap gap-x-6 gap-y-1.5 text-ui text-ink-muted">
            <span >
              {questions.length} Questions, {trim(maxScore)} Marks
            </span>
            {paper.duration_minutes ? (
              <span >
                {paper.duration_minutes} mins
              </span>
            ) : null}
            {attempt.submitted_at ? (
              <span >
                Attempted on {attemptedOn.format(new Date(attempt.submitted_at))}
              </span>
            ) : null}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href={`/paper/${set.id}`} className={buttonClass('outline', 'md', 'min-w-36 bg-surface')}>
              Re-attempt
            </Link>
            <Link href={`/result/${attempt.id}/review`} className={buttonClass('primary', 'md', 'min-w-36')}>
              View solutions
            </Link>
          </div>
        </section>

        {/* The score large, the other figures beside it; the rank in its own card. */}
        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          <section className="rounded-[6px] border border-rule bg-surface px-5 py-6 sm:px-7 lg:col-span-2">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
              <div>
                <p className="text-meta font-medium tracking-wide text-ink-muted uppercase">Score</p>
                <p className="mt-2 text-[2.75rem] leading-none font-semibold text-ink tabular-nums">
                  {trim(score)}
                  <span className="text-[1.5rem] font-normal text-ink-faint">/{trim(maxScore)}</span>
                </p>
              </div>
              <dl className="grid grid-cols-2 gap-x-10 gap-y-1">
                <div>
                  <dt className="text-meta text-ink-muted">Percentage</dt>
                  <dd className="mt-1 text-[1.25rem] leading-tight font-medium text-ink tabular-nums">{percentage}%</dd>
                </div>
                <div>
                  <dt className="text-meta text-ink-muted">Time per question</dt>
                  <dd className="mt-1 text-[1.25rem] leading-tight font-medium text-ink tabular-nums">
                    {duration !== null && questions.length ? clock(duration / questions.length) : '—'}
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          <section className="rounded-[6px] border border-rule bg-surface px-5 py-6 sm:px-7">
            <p className="text-meta font-medium tracking-wide text-ink-muted uppercase">Rank</p>
            {others ? (
              <>
                <p className="mt-2 text-[2.75rem] leading-none font-semibold text-ink tabular-nums">
                  {others.your_rank ?? '—'}
                  <span className="text-[1.5rem] font-normal text-ink-faint">/{others.attempt_count}</span>
                </p>
                <p className="mt-3 text-ui text-ink-muted">
                  Percentile: <span className="font-medium text-ink">{percentile ?? '—'}</span>
                </p>
              </>
            ) : (
              <p className="mt-3 text-ui text-ink-muted">Shows once others sit this paper</p>
            )}
          </section>
        </div>

        {/* Each figure with a bar: how far it got out of its whole. */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          <Meter label="Correct" value={`${counts.correct}/${questions.length}`} fill={counts.correct / (questions.length || 1)} color="var(--correct)" note="Marks obtained" noteValue={`+${trim(gained)}`} />
          <Meter label="Incorrect" value={`${counts.incorrect}/${questions.length}`} fill={counts.incorrect / (questions.length || 1)} color="var(--incorrect)" note="Marks lost" noteValue={lost ? `-${trim(lost)}` : '0'} />
          <Meter label="Skipped" value={`${counts.skipped}/${questions.length}`} fill={counts.skipped / (questions.length || 1)} color="var(--ink-faint)" note="Marks left" noteValue={trim(skippedMarks)} />
          <Meter label="Accuracy" value={`${accuracy}%`} fill={accuracy / 100} color="var(--accent)" />
          <Meter label="Completed" value={`${completed}%`} fill={completed / 100} color="var(--accent)" />
          <Meter
            label="Time taken"
            value={duration !== null ? clock(duration) : '—'}
            fill={duration !== null && paper.duration_minutes ? Math.min(1, duration / (paper.duration_minutes * 60)) : 0}
            color="var(--accent)"
            note={paper.duration_minutes ? 'Out of' : undefined}
            noteValue={paper.duration_minutes ? `${paper.duration_minutes} mins` : undefined}
          />
        </div>

        <div className={`mt-6 grid gap-4 ${others ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
          {others ? (
            <ChartCard title="Compare with topper">
              <CompareBars
                groups={[
                  {
                    label: 'Score',
                    max: 100,
                    show: (n) => `${Math.round(n)}%`,
                    values: { you: percentage, topper: num(best?.topper_percentage), average: num(others.avg_percentage) },
                  },
                  {
                    label: 'Accuracy',
                    max: 100,
                    show: (n) => `${Math.round(n)}%`,
                    values: { you: accuracy, topper: num(best?.topper_accuracy), average: num(best?.avg_accuracy) },
                  },
                  {
                    label: 'Time taken',
                    max: Math.max(duration ?? 0, num(best?.topper_duration_seconds) ?? 0, num(others.avg_duration_seconds) ?? 0),
                    show: (n) => short(n),
                    values: { you: duration, topper: num(best?.topper_duration_seconds), average: num(others.avg_duration_seconds) },
                  },
                ]}
              />
            </ChartCard>
          ) : null}

          <ChartCard title="Questions">
            <Donut
              centre={`${answered}/${questions.length}`}
              caption="attempted"
              parts={outcomeParts.map((key) => ({ key, label: OUTCOME[key].label, value: counts[key], color: OUTCOME[key].color }))}
            />
          </ChartCard>

          <ChartCard title="Time spent">
            <Donut
              centre={duration !== null ? short(duration) : '—'}
              caption="in total"
              show={(n) => short(n)}
              parts={outcomeParts.map((key) => ({ key, label: OUTCOME[key].label, value: timeOn[key], color: OUTCOME[key].color }))}
            />
          </ChartCard>
        </div>

        <ChartCard title="Time per question" className="mt-4">
          <TimeChart
            rows={questions.map((question, i) => ({
              number: question.number,
              seconds: analysed[i].timeSpentSeconds,
              outcome: outcomes[i],
            }))}
          />
        </ChartCard>

        <section className="mt-8">
          <h2 className="mb-3 text-[1.0625rem] leading-snug font-medium text-ink">
            {useTopics ? 'Topic-wise analysis' : 'Question type analysis'}
          </h2>
          <div className="bg-surface">
            <ArticleTable
              caption={useTopics ? 'Topic-wise analysis' : 'Question type analysis'}
              minWidth="40rem"
              head={[useTopics ? 'Topic' : 'Type', 'Questions', 'Correct', 'Wrong', 'Skipped', 'Marks', 'Accuracy']}
              rows={topicRows.map((row) => {
                const tried = row.correct + row.wrong
                return {
                  key: row.group,
                  cells: [
                    row.group,
                    row.questions,
                    <span key="c" className="text-correct">{row.correct}</span>,
                    <span key="w" className="text-incorrect">{row.wrong}</span>,
                    row.skipped,
                    `${trim(row.earned)}/${trim(row.marks)}`,
                    tried ? `${Math.round((row.correct / tried) * 100)}%` : '—',
                  ],
                }
              })}
            />
          </div>
        </section>

        <section className="mt-8">
          <h2 className="mb-3 text-[1.0625rem] leading-snug font-medium text-ink">Question-wise analysis</h2>
          <div className="bg-surface">
            <ArticleTable
              caption="Question-wise analysis"
              minWidth="40rem"
              head={['Question', 'Your answer', 'Correct answer', 'Status', 'Marks', 'Time', 'Solution']}
              rows={questions.map((question, i) => {
                const answer = answerBy.get(question.id) ?? null
                const row = analysed[i]
                const awarded = Number(answer?.marks_awarded ?? 0)
                const outcome = outcomes[i]
                return {
                  key: question.id,
                  cells: [
                    `Q${question.number}`,
                    yourAnswer(question, answer),
                    correctAnswer(question),
                    <span key="s" >
                      <span className="size-2 rounded-full" style={{ background: OUTCOME[outcome].color }} aria-hidden="true" />
                      {OUTCOME[outcome].label}
                    </span>,
                    <span key="m" className={awarded > 0 ? 'text-correct' : awarded < 0 ? 'text-incorrect' : 'text-ink-muted'}>
                      {!row.autoMarked ? '—' : `${awarded > 0 ? '+' : ''}${trim(awarded)}`}
                    </span>,
                    row.timeSpentSeconds !== null ? clock(row.timeSpentSeconds) : '—',
                    <Link
                      key="v"
                      href={`/practice/${set.id}?mode=learning&q=${question.number}`}
                      className="inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      View
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>,
                  ],
                }
              })}
            />
          </div>
        </section>
      </div>
    </div>
  )
}

/** One figure with a thin bar under it, and a line of marks beneath when there is one. */
function Meter({
  label,
  value,
  fill,
  color,
  note,
  noteValue,
}: {
  label: string
  value: string
  fill: number
  color: string
  note?: string
  noteValue?: string
}) {
  return (
    <div className="rounded-[6px] border border-rule bg-surface px-4 py-4 sm:px-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-ui font-medium text-ink">{label}</p>
        <p className="text-ui font-medium whitespace-nowrap text-ink tabular-nums">{value}</p>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-rule">
        <div className="h-full rounded-full" style={{ width: `${Math.round(Math.max(0, Math.min(1, fill)) * 100)}%`, background: color }} />
      </div>
      {note ? (
        <div className="mt-2 flex items-baseline justify-between gap-3 text-meta text-ink-muted">
          <span>{note}</span>
          <span className="tabular-nums">{noteValue}</span>
        </div>
      ) : null}
    </div>
  )
}

/** The database sends numerics as strings; null stays null. */
function num(value: number | string | null | undefined): number | null {
  return value === null || value === undefined ? null : Number(value)
}

/** What the student put: option letters, a value, or that they wrote something. */
function yourAnswer(question: QuestionWithOptions, answer: AttemptAnswerRow | null) {
  if (question.type === 'programming') {
    // A program: how many of its tests it passed at its last Submit.
    const r = answer?.response
    const code = r && typeof r === 'object' && 'code' in r ? (r as unknown as { passed: number; total: number }) : null
    if (!code || code.total === 0) return <span className="text-ink-faint">Not submitted</span>
    const tone = code.passed === code.total ? 'text-correct' : code.passed === 0 ? 'text-incorrect' : 'text-ink'
    return <span className={tone}>{code.passed}/{code.total} tests</span>
  }
  const chosen = new Set(selectedOptionIds(answer?.response))
  if (question.type === 'mcq' || question.type === 'msq') {
    const letters = question.options.filter((o) => chosen.has(o.id)).map((o) => o.label)
    if (letters.length === 0) return <span className="text-ink-faint">—</span>
    // Some of an MSQ's correct options and no wrong one earned part of the marks: neither right nor wrong.
    const tone = answer?.is_correct ? 'text-correct' : Number(answer?.marks_awarded ?? 0) > 0 ? 'text-ink' : 'text-incorrect'
    return <span className={tone}>{letters.join(', ')}</span>
  }
  const value = responseValue(answer?.response)
  if (!value) return <span className="text-ink-faint">—</span>
  if (question.type === 'numerical') {
    return <span className={answer?.is_correct ? 'text-correct' : 'text-incorrect'}>{value}</span>
  }
  return <span className="text-ink-muted">Written</span>
}

function correctAnswer(question: QuestionWithOptions): string {
  if (question.type === 'mcq' || question.type === 'msq') {
    const letters = question.options.filter((o) => o.is_correct).map((o) => o.label)
    return letters.length ? letters.join(', ') : '—'
  }
  if (question.type === 'numerical') return question.correct_answer ?? '—'
  if (question.type === 'programming') return 'All tests passing'
  return 'See solution'
}

function clock(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = Math.round(totalSeconds % 60)
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`
  return `${seconds}s`
}

/** 3 → "3", 2.5 → "2.5", 0.333… → "0.33". */
function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
}
