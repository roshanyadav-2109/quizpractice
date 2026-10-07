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
import { TitleCard } from '@/components/site/Page'
import { ArrowRight } from '@/components/ui/icons'
import { ArticleTable } from '@/components/catalogue/SeoArticle'
import {
  ChartCard,
  CompareBars,
  Donut,
  OUTCOME,
  OUTCOME_ORDER,
  StatCard,
  TimeChart,
  short,
  type Outcome,
} from '@/components/result/ResultCharts'
import { formatSession } from '@/lib/format'
import type { AttemptAnswerRow, AttemptRow, QuestionWithOptions } from '@/types/db'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Your result', robots: { index: false } }

type Params = Promise<{ attemptId: string }>

const WIDE = 'mx-auto w-full max-w-[100rem] px-4 sm:px-6 lg:px-10'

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
  const supabase = await createClient()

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
    <div className="min-h-[calc(100dvh-4rem)] bg-canvas">
      <div className={`${WIDE} py-8`}>
        <TitleCard
          back={paths.subject(subject.slug)}
          title="Your result"
          aside={
            <>
              <Link href={`/practice/${set.id}?mode=learning`} className={buttonClass('outline', 'md')}>
                Learning mode
              </Link>
              <Link href={`/paper/${set.id}`} className={buttonClass('primary', 'md')}>
                Re-attempt
              </Link>
            </>
          }
        />

        <div className={`mt-7 grid grid-cols-2 gap-3 max-md:[&>div:last-child:nth-child(odd)]:col-span-2 sm:gap-4 md:grid-cols-3 ${others ? 'xl:grid-cols-5' : 'xl:grid-cols-3'}`}>
          <StatCard label="Score" value={trim(score)} unit={`/${trim(maxScore)}`} />
          {others ? (
            <>
              <StatCard
                label="Rank"
                value={others.your_rank ?? '—'}
                unit={`/${others.attempt_count}`}
              />
              <StatCard label="Percentile" value={percentile ?? '—'} />
            </>
          ) : null}
          <StatCard label="Accuracy" value={`${accuracy}%`} />
          <StatCard
            label="Time taken"
            value={duration !== null ? clock(duration) : '—'}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-rule bg-surface px-5 py-4">
          <div className="min-w-0">
            <p className="text-meta text-ink-muted">Paper attempted</p>
            <p className="mt-1 text-body font-medium text-ink">
              <Link href={paths.subject(subject.slug)} className="hover:text-accent">
                {subject.name} {examType.name}
              </Link>
              <span className="font-normal text-ink-muted">
                , {formatSession(paper.session_date)}, Set {set.set_code}
              </span>
            </p>
          </div>
          <Link href={`/result/${attempt.id}/review`} className={buttonClass('primary', 'md')}>
            Review the paper
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        <div className={`mt-4 grid gap-4 ${others ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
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
                    <span key="s" className="inline-flex items-center gap-1.5">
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
