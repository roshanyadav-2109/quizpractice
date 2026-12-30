'use client'

import {
  cloneElement,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BlockRenderer } from '@/components/blocks/BlockRenderer'
import { AnswerInput } from './AnswerInput'
import type { CodeSection, CodeSpec } from '@/lib/code/types'
import { CodeQuestion } from '@/components/code/CodeQuestion'
import { ExamTimer } from './ExamTimer'
import { MusicSlot } from '@/components/music/MusicSlot'
import { useSwipeQuestions } from './useSwipeQuestions'
import { LazySolutionPanel } from '@/components/question/LazySolutionPanel'
import { SolvingReveal } from '@/components/question/SolvingReveal'
import { SolutionVideoDock } from '@/components/question/SolutionVideoDock'
import { StudyBuddy } from '@/components/buddy/StudyBuddy'
import { BackLink } from '@/components/site/BackLink'
import { BrandLogo } from '@/components/site/Brand'
import { DiscussionThread, countDiscussion } from '@/components/question/DiscussionPanel'
import { ReportButton } from '@/components/question/ReportButton'
import { RoughWorkButton, RoughWorkPanel } from './RoughWork'
import { InkButton, InkLayer, InkToolbar, useQuestionInk } from './QuestionInk'
import { gradeQuestion, isAnswered } from '@/lib/scoring'
import type { QuestionResult } from '@/lib/scoring'
import type { LearningProgress } from '@/lib/learning-progress'
import type { AnswerResponse, QuestionWithOptions } from '@/types/db'
import { buttonClass } from '@/components/ui/primitives'
import { PaletteLegend, QuestionPalette } from './QuestionPalette'
import { PALETTE_LEGEND, PALETTE_ORDER, legendClasses, paletteStateFor, type PaletteState } from './palette-state'
import { useQuestionTiming } from './useQuestionTiming'
import { Calculator } from './Calculator'
import { ResourcesButton, ResourcesRail } from './ResourcesRail'
import type { ResourceItem } from '@/lib/resources'
import { SignInLink, useSignIn } from '@/components/site/AuthDialog'
import { Trail } from '@/components/site/Page'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  ArrowLeft,
  ArrowRight,
  BookmarkSimple,
  CaretRight,
  CaretUp,
  CaretDown,
  ChatCircleText,
  Check,
  CheckCircle,
  Info,
  SquaresFour,
  WarningCircle,
  X,
  XCircle,
} from '@/components/ui/icons'

export interface ExamRunnerProps {
  setId: string
  mode: 'exam' | 'learning'
  questions: QuestionWithOptions[]
  /** How to run and check each OPPE (programming) question, by question id. */
  codeSpecs?: Record<string, CodeSpec>
  /** OPPE sections with their rules, e.g. "Solve any one", shown in the question list. */
  codeSections?: CodeSection[]
  meta: {
    examTypeName: string
    subjectName: string
    subjectSlug: string
    /** "January 2026 term" — the term this sitting belongs to. */
    termLabel: string | null
    sessionLabel: string
    setCode: string
    totalMarks: number
    durationMinutes: number | null
  }
  /** Study resources for this paper (Admin > Resources), in the left rail. */
  resources?: ResourceItem[]
  /** Our advertisers' spaces on a paper (SponsorSlot.tsx): beside the question on a computer, under it on a phone in learning mode. */
  sponsors?: { side: React.ReactNode; under: React.ReactNode[] }
  isSignedIn: boolean
  /**
   * A signed-out preview: only the paper's first questions are here. `total`
   * is how many the paper has; the rest open after a Google sign-in. `items`
   * names them (an OPPE paper lists every question by title, locked ones too).
   */
  locked?: { total: number; items?: { number: number; title: string | null; section: string | null }[] }
  /** Question number to open on — "Solution →" in a result lands here. */
  startAt?: number
  /** A saved learning-mode place, loaded by the paper page. */
  saved?: LearningProgress | null
  /**
   * A submitted attempt, read back: the learning-mode screen opened already
   * marked, with the answers the student gave and the marks they were given.
   * Nothing can be changed and nothing is saved.
   */
  attempt?: {
    id: string
    responses: Record<string, AnswerResponse>
    score: number
    maxScore: number
    results: QuestionResult[]
  }
  /**
   * Retrying mistakes rather than sitting one paper: the same learning-mode
   * screen, titled and linked for the mistake bank, each question labelled
   * with the paper it came from, and every check saved to the bank.
   */
  review?: {
    backHref: string
    title: string
    subtitle: string
    /** Where each question came from, keyed by question id. */
    sources: Record<string, string>
    /** What the back arrow says: "Back to the mistake bank" unless the list is something else. */
    backLabel?: string
    /** The mode's name beside the palette on a phone: "Mistakes" unless the list is something else. */
    label?: string
  }
}

interface GradeResponse {
  saved: boolean
  attemptId?: string
  score: number
  maxScore: number
  correctCount: number
  autoMarkedCount: number
  manualCount: number
  results: QuestionResult[]
}

const TYPE_LABEL: Record<QuestionWithOptions['type'], string> = {
  mcq: 'Single correct',
  msq: 'Multiple correct',
  numerical: 'Numerical answer',
  subjective: 'Written answer',
  programming: 'Programming',
}

/**
 * The exam runner: a full-viewport computer-based test.
 *
 * One question at a time, the palette on the right, the actions pinned under
 * the question — the layout of the real CBT, down to its labels, because an
 * unfamiliar exam interface costs students time they should be spending on
 * the paper.
 *
 * Learning mode is the same screen without the clock, and without giving the
 * answer away: the key stays hidden until Check answer, which marks the pick
 * right or wrong and opens the explanation under the options. The discussion
 * is a tab pinned under the palette that opens a panel from the right, so
 * nobody has to scroll past the question to find it.
 */
export function ExamRunner(props: ExamRunnerProps) {
  const { setId, mode, questions, meta, isSignedIn, startAt, review, locked, attempt, saved, resources = [], sponsors } = props
  // Picking and typing answers is open to all; seeing an answer and submitting ask for a Google sign-in.
  const { openSignIn } = useSignIn()
  const router = useRouter()
  const learning = mode === 'learning'
  // Learning mode keeps its own scratch answers: checking yourself against the
  // key must never leak into — or be restored from — a timed attempt.
  const storageKey = attempt
    ? `qp:review:${attempt.id}`
    : review
      ? setId === 'mistakes'
        ? 'qp:mistakes'
        : `qp:review:${setId}`
      : learning
        ? `qp:learning:${setId}`
        : `qp:attempt:${setId}`

  /**
   * In-progress answers survive a refresh — refreshing mid-paper is common and
   * losing twenty answers to it is unforgivable. The saved draft is read through
   * useSyncExternalStore so hydration uses the server snapshot and swaps in the
   * real value afterwards, with no mismatch and no cascading render. `edits`
   * takes over the moment the student changes anything.
   */
  const draftJson = useSyncExternalStore(subscribeToDraft, () => readDraft(storageKey), () => EMPTY_DRAFT)
  const draft = useMemo(() => parseDraft(draftJson), [draftJson])
  // A saved place (signed-in, learning mode) takes the place of the browser's draft: its answers, flags, checked questions and position.
  const resumable = Boolean(saved && learning && !review && !attempt)
  const [edits, setEdits] = useState<Draft | null>(() => (resumable && saved ? { responses: saved.responses, marked: saved.marked } : null))

  const responses = attempt?.responses ?? edits?.responses ?? draft.responses
  const markedIds = edits?.marked ?? draft.marked
  const marked = useMemo(() => new Set(markedIds), [markedIds])

  const [graded, setGraded] = useState<GradeResponse | null>(() =>
    attempt
      ? {
          saved: true,
          attemptId: attempt.id,
          score: attempt.score,
          maxScore: attempt.maxScore,
          correctCount: attempt.results.filter((r) => r.isCorrect).length,
          autoMarkedCount: attempt.results.filter((r) => r.autoMarked).length,
          manualCount: attempt.results.filter((r) => !r.autoMarked).length,
          results: attempt.results,
        }
      : null,
  )
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [index, setIndex] = useState(() =>
    Math.max(0, questions.findIndex((q) => q.number === (startAt ?? (resumable ? saved?.position : undefined)))),
  )
  const [drawerOpen, setDrawerOpen] = useState(false)
  // Where the small now-playing card of the study music shows while its panel is closed: in the free strip beside the
  // question, or on an OPPE paper in the left section, under the question list. Nowhere else, so it takes no room.
  const [sideSlot, setSideSlot] = useState<HTMLElement | null>(null)
  // The free strip to the right of the question column, when the screen is wide enough to leave one.
  const [stripSlot, setStripSlot] = useState<HTMLElement | null>(null)
  const [stripRoom, setStripRoom] = useState(false)
  // The study buddy stands full size in that strip when it is wide enough; elsewhere (a phone, a narrow window) it is small.
  const [buddyRoom, setBuddyRoom] = useState(false)
  const [discussionOpen, setDiscussionOpen] = useState(false)
  const [discussionCounts, setDiscussionCounts] = useState<Record<string, number>>({})
  // Learning mode keeps the key back until asked: the questions checked so far.
  const [checked, setChecked] = useState<Set<string>>(
    () => new Set(resumable && saved ? saved.checked.filter((id) => questions.some((q) => q.id === id)) : []),
  )
  // "Continuing where you left off", shown once on arrival when there is something saved to continue.
  const [resumeNote, setResumeNote] = useState(
    () => resumable && Boolean(saved && (Object.keys(saved.responses).length > 0 || saved.checked.length > 0 || (saved.position ?? 1) > 1)),
  )
  const elapsedRef = useRef(0)
  // An OPPE paper can be submitted at any time: there is no waiting period.
  const submitWait = 0
  const scroller = useRef<HTMLDivElement>(null)
  const questionPane = useRef<HTMLDivElement>(null)
  const questionColumn = useRef<HTMLDivElement>(null)
  const solutionAnchor = useRef<HTMLDivElement>(null)
  // The question column is at most 56rem wide and centred; when the pane leaves at least 130px on each side of it (room for the 120px card), the
  // study music's card has a place there.
  useEffect(() => {
    const pane = questionPane.current
    if (!pane || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      setStripRoom((pane.clientWidth - 896) / 2 >= 130)
      setBuddyRoom((pane.clientWidth - 896) / 2 >= 150)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [])
  const submitDialog = useRef<HTMLDialogElement>(null)
  const instructionsDialog = useRef<HTMLDialogElement>(null)
  // The rough-work board beside the question; it stays open from question to question.
  const [roughOpen, setRoughOpen] = useState(false)

  const question = questions[index] ?? null
  const activeId = question?.id ?? null

  // NTA separates "never opened" from "opened and left", and that difference
  // is the whole point of the "not answered" state. A question counts as
  // visited the moment it is put on screen.
  const [visited, setVisited] = useState<Set<string>>(
    () => new Set(questions[index] ? [questions[index].id] : []),
  )
  const snapshotTimings = useQuestionTiming(activeId, graded !== null)

  useEffect(() => {
    if (graded || !edits) return
    try {
      localStorage.setItem(storageKey, JSON.stringify(edits))
    } catch {
      // Not being able to persist is not worth interrupting the attempt.
    }
  }, [edits, storageKey, graded])

  // A signed-in student's place in a learning-mode paper is saved a moment after each change, and the moment the page is left.
  const saveProgress = learning && isSignedIn && !review && !attempt
  const pendingSave = useRef<string | null>(null)
  const firstRun = useRef(true)
  useEffect(() => {
    if (!saveProgress) return
    // The first run is the page just opening: nothing has changed yet.
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    pendingSave.current = JSON.stringify({
      setId,
      responses: edits?.responses ?? draft.responses,
      marked: edits?.marked ?? draft.marked,
      checked: [...checked],
      position: questions[index]?.number ?? null,
    })
    const send = () => {
      const body = pendingSave.current
      if (!body) return
      pendingSave.current = null
      void fetch('/api/learning-progress', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {})
    }
    const timer = window.setTimeout(send, 1200)
    const onHide = () => {
      if (document.visibilityState === 'hidden') send()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onHide)
      // Leaving the screen with a change not yet sent (another question, another page): send it now.
      send()
    }
  }, [saveProgress, edits, checked, index, setId, questions, draft])

  const answersVisible = graded !== null || learning

  // The Discussion tab says how many comments there are, so a count is read
  // for each question as it comes on screen — never the threads themselves.
  useEffect(() => {
    if (!answersVisible || !activeId || discussionCounts[activeId] !== undefined) return
    let cancelled = false
    countDiscussion(activeId).then((count) => {
      if (!cancelled && count !== null) setDiscussionCounts((current) => ({ ...current, [activeId]: count }))
    })
    return () => {
      cancelled = true
    }
  }, [answersVisible, activeId, discussionCounts])

  // Escape closes the discussion panel.
  useEffect(() => {
    if (!discussionOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDiscussionOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [discussionOpen])

  const resultsById = useMemo(() => {
    if (!graded) return new Map<string, QuestionResult>()
    return new Map(graded.results.map((result) => [result.questionId, result]))
  }, [graded])

  const stateFor = useCallback(
    (questionId: string): PaletteState =>
      paletteStateFor({
        answered: isAnswered(responses[questionId]),
        visited: visited.has(questionId),
        marked: marked.has(questionId),
      }),
    [responses, visited, marked],
  )

  const verdictFor = useCallback(
    (questionId: string): 'correct' | 'incorrect' | null => {
      const result = resultsById.get(questionId)
      // A submitted attempt read back: a question left blank was skipped, not got wrong.
      if (attempt && !isAnswered(responses[questionId])) return null
      if (result?.autoMarked) return result.isCorrect ? 'correct' : 'incorrect'
      // A question checked in learning mode shows its verdict on the palette too.
      if (learning && checked.has(questionId) && isAnswered(responses[questionId])) {
        const target = questions.find((q) => q.id === questionId)
        const own = target ? gradeQuestion(target, responses[questionId]) : null
        if (own?.autoMarked) return own.isCorrect ? 'correct' : 'incorrect'
      }
      return null
    },
    [resultsById, learning, checked, responses, questions, attempt],
  )

  // Signed out, only the paper's first questions are here; the rest are
  // numbers on the palette. Opening one of them — from the palette, Next or
  // the arrow keys — asks for a Google sign-in and lands on it afterwards.
  const lastNumber = questions.at(-1)?.number ?? 0
  const lockedNumbers =
    locked && locked.total > questions.length
      ? Array.from({ length: locked.total - questions.length }, (_, i) => lastNumber + 1 + i)
      : []
  const paletteQuestions = [...questions, ...lockedNumbers.map((number) => ({ id: `locked:${number}`, number }))]
  const askToSignIn = (number: number) => openSignIn(`/practice/${setId}?mode=learning&q=${number}`)

  function goTo(next: number) {
    const target = questions[next]
    if (!target) {
      if (next >= questions.length && lockedNumbers.length > 0) askToSignIn(lockedNumbers[0])
      return
    }
    setIndex(next)
    setVisited((current) => (current.has(target.id) ? current : new Set(current).add(target.id)))
    setDrawerOpen(false)
    scroller.current?.scrollTo({ top: 0 })
  }

  // The pen on the question, with ink of its own for each question.
  const ink = useQuestionInk(`${setId}:${question?.id ?? ''}`)
  // On a touch screen, a sideways swipe on the question moves to the next or the previous one (not on coding questions,
  // whose editor takes the finger, nor with the rough-work board open).
  useSwipeQuestions({
    surface: scroller,
    content: questionColumn,
    enabled: question?.type !== 'programming' && !roughOpen && !ink.open,
    index,
    canPrev: index > 0,
    canNext: index < questions.length - 1,
    onPrev: () => goTo(index - 1),
    onNext: () => goTo(index + 1),
  })

  const jumpTo = (questionId: string) =>
    questionId.startsWith('locked:')
      ? askToSignIn(Number(questionId.slice('locked:'.length)))
      : goTo(questions.findIndex((q) => q.id === questionId))

  function checkAnswer(questionId: string) {
    setChecked((current) => new Set(current).add(questionId))
    // A retried mistake is recorded in the bank; the server marks it again
    // against the key rather than trusting this screen's verdict.
    if (review) {
      void fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId,
          response: responses[questionId] ?? null,
          timeSpentSeconds: snapshotTimings()[questionId],
        }),
      }).catch(() => {})
    }
  }

  /** Puts a checked question back as it was: unanswered and unmarked. */
  function tryAgain(questionId: string) {
    setChecked((current) => {
      const next = new Set(current)
      next.delete(questionId)
      return next
    })
    clearResponse(questionId)
  }

  // ← and → step between questions, as Previous and Next do.
  const step = useEffectEvent((by: number) => goTo(index + by))
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return
      // Never while typing — an answer, a number, code, a comment — or while a
      // dialog is up. On an option the arrows move the question instead of
      // quietly changing the chosen answer, as a browser would by default.
      const target = event.target as HTMLElement | null
      if (target?.closest('textarea, select, [contenteditable="true"], [role="combobox"]')) return
      if (target instanceof HTMLInputElement && target.type !== 'radio' && target.type !== 'checkbox') return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      step(event.key === 'ArrowRight' ? 1 : -1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const setResponse = useCallback(
    (questionId: string, response: AnswerResponse) => {
      setEdits((current) => {
        const base = current ?? draft
        return { ...base, responses: { ...base.responses, [questionId]: response } }
      })
    },
    [draft],
  )

  function toggleMarked(questionId: string) {
    setEdits((current) => {
      const base = current ?? draft
      const next = base.marked.includes(questionId)
        ? base.marked.filter((id) => id !== questionId)
        : [...base.marked, questionId]
      return { ...base, marked: next }
    })
  }

  function clearResponse(questionId: string) {
    setEdits((current) => {
      const base = current ?? draft
      const next = { ...base.responses }
      delete next[questionId]
      return { ...base, responses: next }
    })
  }

  async function submit() {
    // Answers are kept in the browser, so signing in and coming back loses none of them.
    if (!isSignedIn) {
      submitDialog.current?.close()
      openSignIn(`/practice/${setId}`)
      return
    }
    setSubmitting(true)
    setError(null)

    try {
      const response = await fetch('/api/attempts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          setId,
          mode,
          responses,
          durationSeconds: elapsedRef.current,
          timings: snapshotTimings(),
        }),
      })

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error ?? 'Could not mark this attempt.')
      }

      const result = (await response.json()) as GradeResponse
      try {
        localStorage.removeItem(storageKey)
      } catch {
        // Nothing to clean up if storage is unavailable.
      }
      submitDialog.current?.close()

      // A saved attempt has a full analysis page; that is where to land.
      if (result.attemptId) {
        router.push(`/result/${result.attemptId}`)
        return
      }
      setGraded(result)
      goTo(0)
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not mark this attempt.')
      submitDialog.current?.close()
    } finally {
      setSubmitting(false)
    }
  }

  /** Learning mode: forget the answers, the checks and the place, here and (signed in) on the account, and begin again at question 1. */
  function startFresh() {
    if (!window.confirm('Clear your answers and start this paper again from question 1?')) return
    pendingSave.current = null
    setEdits({ responses: {}, marked: [] })
    setChecked(new Set())
    setResumeNote(false)
    setError(null)
    try {
      localStorage.removeItem(storageKey)
    } catch {
      // Ignored.
    }
    if (saveProgress) void fetch(`/api/learning-progress?setId=${setId}`, { method: 'DELETE', keepalive: true }).catch(() => {})
    goTo(0)
  }

  function reset() {
    if (!window.confirm('Clear every answer and start this paper again?')) return
    setEdits({ responses: {}, marked: [] })
    setGraded(null)
    setError(null)
    try {
      localStorage.removeItem(storageKey)
    } catch {
      // Ignored.
    }
    goTo(0)
  }

  const counts = questions.reduce<Record<PaletteState, number>>(
    (tally, q) => {
      tally[stateFor(q.id)] += 1
      return tally
    },
    { not_visited: 0, visited: 0, answered: 0, review: 0, answered_review: 0 },
  )

  if (!question) {
    return (
      <div className="flex h-dvh items-center justify-center p-6">
        <EmptyState framed={false} art="coming-soon" title="This paper has no questions yet">
          It is still being prepared. Try another paper from the same subject.
        </EmptyState>
      </div>
    )
  }

  const result = resultsById.get(question.id) ?? null
  const showAnswers = answersVisible
  const isMarked = marked.has(question.id)
  const answered = isAnswered(responses[question.id])
  // What the options show. In learning mode nothing, until Check answer: then
  // the pick is marked right or wrong — or, with nothing picked, the key is
  // simply shown, unjudged.
  const checkedHere = learning && checked.has(question.id)
  const revealed = graded !== null || checkedHere
  const shownResult = graded
    ? (result ?? learningModeResult(question))
    : checkedHere
      ? answered
        ? gradeQuestion(question, responses[question.id])
        : learningModeResult(question)
      : null
  const verdict = graded ? (attempt && !answered ? null : result) : checkedHere && answered ? shownResult : null
  const last = index === questions.length - 1
  const negative = Number(question.negative_marks)

  // An OPPE paper lists its questions by section and title, on the left, as the OPPE screen does. Signed out,
  // the questions past the preview are listed too: opening one asks for a sign-in.
  const oppeList = questions.every((q) => q.type === 'programming' && props.codeSpecs?.[q.id])
    ? [
        ...questions.map((q) => ({
          id: q.id,
          number: q.number,
          title: props.codeSpecs?.[q.id]?.title || `Question ${q.number}`,
          section: props.codeSpecs?.[q.id]?.section ?? null,
        })),
        ...(locked?.items ?? []).map((item) => ({
          id: `locked:${item.number}`,
          number: item.number,
          title: item.title || `Question ${item.number}`,
          section: item.section,
        })),
      ].reduce<{ name: string | null; note: string | null; items: { id: string; number: number; title: string }[] }[]>((groups, q) => {
        const { section: name, ...item } = q
        const last = groups.at(-1)
        if (last && last.name === name) last.items.push(item)
        else groups.push({ name, note: props.codeSections?.find((s) => s.name === name)?.note ?? null, items: [item] })
        return groups
      }, [])
    : undefined

  const palettePane = (
    <PalettePane
      list={oppeList}
      questions={paletteQuestions}
      stateFor={stateFor}
      verdictFor={verdictFor}
      activeId={question.id}
      onJump={jumpTo}
      musicRef={setSideSlot}
      sponsor={sponsors?.side}
      discussion={
        showAnswers
          ? {
              count: discussionCounts[question.id],
              open: discussionOpen,
              onToggle: () => {
                // From the phone's palette sheet, the sheet makes way first.
                setDrawerOpen(false)
                setDiscussionOpen((open) => !open)
              },
            }
          : undefined
      }
      footer={
        attempt ? (
          <div className="flex flex-col gap-2">
            <Link href={`/result/${attempt.id}`} className={buttonClass('outline', 'lg', 'w-full')}>
              Back to result
            </Link>
            <Link href={`/paper/${setId}`} className={buttonClass('primary', 'lg', 'w-full')}>
              Re-attempt
            </Link>
          </div>
        ) : graded ? (
          <div className="flex flex-col gap-2">
            <Link href={`/practice/${setId}?mode=learning`} className={buttonClass('primary', 'lg', 'w-full')}>
              Review with solutions
            </Link>
            <button type="button" onClick={reset} className={buttonClass('outline', 'lg', 'w-full')}>
              Try again
            </button>
          </div>
        ) : learning ? (
          review || !isSignedIn || (Object.keys(responses).length === 0 && checked.size === 0) ? null : (
            <button type="button" onClick={startFresh} className={buttonClass('outline', 'md', 'w-full')}>
              Start fresh
            </button>
          )
        ) : (
          <div className="flex flex-col gap-2">
            {error ? (
              <p className="flex items-start gap-2 rounded-control bg-incorrect-soft px-3 py-2 text-meta text-incorrect">
                <WarningCircle size={16} className="mt-0.5 shrink-0" />
                {error}
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => submitDialog.current?.showModal()}
              disabled={submitting || submitWait > 0}
              className={buttonClass('primary', 'lg', 'w-full')}
            >
              {submitWait > 0 ? `Submit opens in ${submitWait} min` : 'Submit paper'}
            </button>
          </div>
        )
      }
    />
  )

  // An OPPE coding question gets its own split screen: question and tests beside the editor.
  const codeSpec = question.type === 'programming' ? props.codeSpecs?.[question.id] : undefined

  const questionHeader = (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-card font-medium text-ink tabular-nums">
          Question {question.number}
        </h1>
        <span className="rounded-md bg-correct-soft px-2 py-0.5 text-meta text-correct tabular-nums">
          +{Number(question.marks)}
        </span>
        <span className="rounded-md bg-incorrect-soft px-2 py-0.5 text-meta text-incorrect tabular-nums">
          −{negative}
        </span>
        {question.type === 'programming' ? null : <span className="text-meta text-ink-faint">{TYPE_LABEL[question.type]}</span>}

        {verdict?.autoMarked ? (
          <span
            className={`flex items-center gap-1.5 text-meta ${
              verdict.isCorrect ? 'text-correct' : verdict.partial ? 'text-ink' : 'text-incorrect'
            }`}
          >
            {verdict.isCorrect || verdict.partial ? <CheckCircle size={16} weight="fill" /> : <XCircle size={16} weight="fill" />}
            {verdict.isCorrect ? 'Correct' : verdict.partial ? 'Partly correct' : 'Incorrect'}, {verdict.marksAwarded > 0 ? '+' : ''}
            {verdict.marksAwarded}
          </span>
        ) : null}

        <span className="ml-auto" />
        {question.type === 'programming' ? null : <InkButton ink={ink} />}
        <button
          type="button"
          onClick={() => instructionsDialog.current?.showModal()}
          className="hidden items-center gap-1.5 text-meta text-ink-muted hover:text-ink md:inline-flex"
        >
          <Info size={16} aria-hidden="true" />
          Instructions
        </button>
      </div>
  )

  return (
    // Fixed to the visual viewport rather than sized with h-dvh: the root
    // layout's body is min-h-screen (100vh), and where the browser's 100vh and
    // 100dvh disagree (Windows display scaling with a browser zoom, mobile
    // toolbars) an h-dvh runner would sit shorter than the body and leave a gap
    // with a page scrollbar. Fixed inset-0 always fills the real viewport.
    <div className="fixed inset-0 flex min-h-0 flex-col overscroll-none bg-surface">
      {/* Header: the paper, the logo, the mode, and the clock. On a wide screen it is three columns, so the logo sits
          in the very middle and a long paper name is cut short before it, never under it. Learning mode on a phone has no
          paper name: back and music on the left, the logo in the middle, instructions and questions on the right. */}
      <header className="relative flex h-16 shrink-0 items-center gap-3 border-b border-rule px-3 sm:px-5 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <BackLink
            href={review?.backHref ?? `/paper/${setId}`}
            aria-label={review ? (review.backLabel ?? 'Back to the mistake bank') : 'Leave the paper'}
            title={review ? (review.backLabel ?? 'Back to the mistake bank') : 'Leave the paper — your answers stay saved on this device'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-ink hover:bg-surface-2"
          >
            <ArrowLeft size={20} />
          </BackLink>
          <div className={`min-w-0 flex-1 ${learning && !attempt ? 'max-md:sr-only' : ''}`}>
            {review ? (
              <>
                <p className="truncate text-ui font-medium text-ink">{review.title}</p>
                <p className="truncate text-meta text-ink-faint">{review.subtitle}</p>
              </>
            ) : (
              <>
                <p className="truncate text-ui font-medium text-ink">
                  <Trail
                    parts={[
                      meta.subjectName,
                      <span key="exam" className="font-normal text-ink-muted">
                        {meta.examTypeName}
                      </span>,
                    ]}
                  />
                </p>
                <p className="truncate text-meta text-ink-faint tabular-nums">
                  <Trail
                    parts={[meta.termLabel, meta.sessionLabel, meta.setCode ? `Set ${meta.setCode}` : null].filter(
                      (part): part is string => Boolean(part),
                    )}
                  />
                </p>
              </>
            )}
          </div>
        </div>

        {/* The site's logo, shown only: not a link, so a tap in the middle of a timed paper cannot leave it. */}
        <div className="hidden lg:flex">
          <BrandLogo />
        </div>

        <div className={`flex shrink-0 items-center gap-3 lg:justify-self-end ${learning && !attempt ? 'max-md:gap-0' : ''}`}>
          {review || attempt ? null : <ModeSwitch setId={setId} mode={mode} isSignedIn={isSignedIn} className="hidden md:flex" />}

          {/* Optional study music: closed and silent until the student opens it. */}
          {/* It and the discussion take the same place at the right: opening one closes the other. */}
          <span className={learning && !attempt ? 'md:contents max-md:absolute max-md:left-14' : 'contents'}>
            <MusicSlot
              hint={learning}
              slot={oppeList ? sideSlot : stripRoom ? stripSlot : null}
              slotLayout={oppeList ? 'row' : 'strip'}
              otherOpen={showAnswers && discussionOpen}
              onOpen={() => setDiscussionOpen(false)}
            />
          </span>

          {/* A scientific calculator, in every paper, closed until asked for. On a phone its button is in the bottom bar, beside
              the flag (below), clear of the study buddy and the options; an OPPE paper, with no such bar, keeps the corner one. */}
          <Calculator phoneButton={oppeList ? 'corner' : 'none'} />

          {learning ? (
            attempt ? (
              <span className="rounded-control bg-surface-2 px-3 py-2 text-meta text-ink-muted">Your answers</span>
            ) : (
              // The phone's logo, in the very middle of the bar. Shown only, as on a computer.
              <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 md:hidden">
                <BrandLogo />
              </span>
            )
          ) : (
            <ExamTimer countdownFrom={meta.durationMinutes} frozen={graded !== null} elapsedRef={elapsedRef} />
          )}

          <button
            type="button"
            onClick={() => instructionsDialog.current?.showModal()}
            aria-label="Instructions"
            title="Instructions"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-surface-2 md:hidden"
          >
            <Info size={22} />
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open the question palette"
            className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-ink transition-colors hover:bg-surface-2 lg:hidden"
          >
            <SquaresFour size={24} />
          </button>
        </div>
      </header>

      {/* Phone, timed paper only: the strip under the navbar the clock sits in (see ExamTimer). Learning mode has no clock, so no strip. */}
      {learning ? null : <div className="h-12 shrink-0 border-b border-rule bg-surface-2 md:hidden" />}

      <div className="flex min-h-0 flex-1">
        <ResourcesRail items={resources} subject={meta.subjectName} />
        {oppeList ? <aside className="hidden w-[18.75rem] shrink-0 border-r border-rule lg:block">{palettePane}</aside> : null}

        {/* The question. */}
        <main className="flex min-w-0 flex-1 flex-col">
          {/* With rough work open, the board sits beside the question (below it on a tablet). */}
          <div className={roughOpen ? 'flex min-h-0 flex-1 flex-col lg:flex-row' : 'contents'}>
          {/* The question scrolls; the video dock sits over its bottom-left corner. */}
          <div ref={questionPane} className="relative min-h-0 min-w-0 flex-1">
          {/* The study music's small card, in the white strip beside the question (the column keeps its place). */}
          {oppeList || !stripRoom ? null : (
            <div className="pointer-events-none absolute top-6 right-5 z-10 flex justify-end" style={{ width: 'calc((100% - 56rem) / 2 - 0.75rem)' }}>
              <div ref={setStripSlot} className="pointer-events-auto w-full empty:hidden" />
            </div>
          )}
          {codeSpec ? (
            <div ref={scroller} className="h-full overflow-y-auto lg:overflow-hidden">
              <CodeQuestion
                key={question.id}
                header={questionHeader}
                body={<BlockRenderer blocks={question.body} />}
                spec={codeSpec}
                code={(() => { const r = responses[question.id]; return r && 'code' in r ? r.code : null })()}
                // Learning mode shows the solution on its own tab; an exam never loads it. Signed out, the tab
                // stays locked and asks nothing of the server.
                solution={
                  learning ? (
                    isSignedIn ? (
                      <LazySolutionPanel questionId={question.id} showKind={false} question={question} />
                    ) : (
                      <LockedSolution onSignIn={() => askToSignIn(question.number)} />
                    )
                  ) : undefined
                }
                disabled={revealed}
                helpFor={learning && isSignedIn ? question.id : undefined}
                onNeedSignIn={isSignedIn ? undefined : () => askToSignIn(question.number)}
                onChange={(code) => setResponse(question.id, { code, passed: 0, total: 0 })}
                onSubmitted={({ passed, total }) => {
                  const r = responses[question.id]
                  setResponse(question.id, { code: r && 'code' in r ? r.code : (codeSpec.starterCode ?? ''), passed, total })
                }}
              />
            </div>
          ) : (
          <div ref={scroller} className="h-full overflow-y-auto">
            <div ref={questionColumn} className={`relative mx-auto min-h-full max-w-4xl px-4 py-5 sm:px-8 sm:py-6 ${revealed && learning ? 'pb-36 sm:pb-36' : ''}`}>
              {/* The heading row stays above the ink, so the pen can be turned off from it. */}
              <InkLayer key={question.id} ink={ink} />
              {graded && !attempt ? <GradedBanner graded={graded} isSignedIn={isSignedIn} /> : null}

              {resumeNote ? (
                <div className="mb-4 flex items-center justify-between gap-3 rounded-control bg-surface-2 px-3.5 py-2.5 text-meta text-ink-muted">
                  <span className="min-w-0">
                    Continuing where you left off
                    {saved && Object.keys(saved.responses).length > 0 ? `, ${Object.keys(saved.responses).length} answered` : ''}.
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={startFresh} className="rounded-control px-2 py-1 text-ink underline-offset-4 hover:underline">
                      Start fresh
                    </button>
                    <button
                      type="button"
                      onClick={() => setResumeNote(false)}
                      aria-label="Dismiss"
                      className="flex h-7 w-7 items-center justify-center rounded-control hover:bg-surface-3"
                    >
                      <X size={14} />
                    </button>
                  </span>
                </div>
              ) : null}

              <div className="relative z-10">{questionHeader}</div>

              {review?.sources[question.id] ? (
                <p className="mt-2 text-meta text-ink-faint">{review.sources[question.id]}</p>
              ) : null}

              <div className="paper mt-5 text-ink">
                <BlockRenderer blocks={question.body} />
              </div>

              <AnswerInput
                question={question}
                response={responses[question.id] ?? null}
                result={shownResult}
                disabled={revealed}
                isSignedIn={isSignedIn}
                onChange={(response) => setResponse(question.id, response)}
              />

              {learning && !graded ? (
                <div className="mt-5">
                  {checkedHere ? (
                    <button type="button" onClick={() => tryAgain(question.id)} className={buttonClass('outline', 'md')}>
                      Try again
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          isSignedIn
                            ? checkAnswer(question.id)
                            : openSignIn(`/practice/${setId}?mode=learning&q=${question.number}`)
                        }
                        className={buttonClass('primary', 'md')}
                      >
                        {answered ? 'Check answer' : 'Show answer'}
                      </button>
                    </div>
                  )}
                </div>
              ) : null}

              {revealed ? (
                <>
                  <div ref={solutionAnchor} className="mt-6 scroll-mt-6">
                    {learning ? (
                      <SolvingReveal key={question.id} questionId={question.id}>
                        <LazySolutionPanel questionId={question.id} question={question} />
                      </SolvingReveal>
                    ) : (
                      // Exam mode never loads solutions; point at learning mode
                      // rather than claim there are none.
                      <Link
                        href={`/practice/${setId}?mode=learning&q=${question.number}`}
                        className="text-ui text-accent hover:underline"
                      >
                        See the explanation in learning mode
                      </Link>
                    )}
                  </div>

                  {learning && question.topics.length > 0 ? (
                    <div className="mt-6">
                      <p className="label mb-2">Related topics</p>
                      <div className="flex flex-wrap gap-2">
                        {question.topics.map((topic) => (
                          <Link
                            key={topic}
                            href={`/search?q=${encodeURIComponent(topic)}`}
                            className="inline-flex h-8 items-center rounded-control border border-rule bg-surface px-3 text-meta text-ink-muted transition-colors hover:border-rule-strong hover:text-ink"
                          >
                            {topic}
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : null}

              {/* Well below the answers, so it is never pressed by mistake. A computer has the one beside the question instead. */}
              {learning && !attempt && sponsors?.under.length ? (
                <div className="relative z-10 mt-12 lg:hidden">{sponsors.under[index % sponsors.under.length]}</div>
              ) : null}
            </div>
          </div>
          )}
          {codeSpec ? null : <InkToolbar ink={ink} small={roughOpen} />}
          {/* The study buddy, standing on the button bar in the corner (components/buddy). Learning mode only. */}
          {learning && !graded ? (
            <StudyBuddy
              questionId={question.id}
              compact={!buddyRoom || Boolean(codeSpec)}
              code={Boolean(codeSpec)}
              revealed={!codeSpec && revealed}
              verdict={(() => {
                if (codeSpec) {
                  // A programming question's verdict is its last test run.
                  const r = responses[question.id]
                  if (!r || !('total' in r) || !r.total) return null
                  return r.passed === r.total ? 'right' : r.passed > 0 ? 'partial' : 'wrong'
                }
                if (!verdict) return null
                return verdict.isCorrect === true ? 'right' : verdict.partial ? 'partial' : verdict.isCorrect === false ? 'wrong' : null
              })()}
              answerKey={JSON.stringify(responses[question.id] ?? null)}
              canLoadSolutions={isSignedIn}
              onReveal={() => (isSignedIn ? checkAnswer(question.id) : askToSignIn(question.number))}
              onShowSolution={() => solutionAnchor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              onDiscuss={() => {
                setDrawerOpen(false)
                setDiscussionOpen(true)
              }}
            />
          ) : null}
          {/* From a tablet up only: on a phone the video plays inside the solution below (SolutionPanel). */}
          {revealed && learning ? <div className="hidden md:contents"><SolutionVideoDock
              questionId={question.id}
              bounds={questionPane}
              column={questionColumn}
              caption={{
                number: question.number,
                // A short code where the subject's slug is one (DBMS), else its name.
                subject: review ? null : /^[a-z0-9]{2,6}$/.test(meta.subjectSlug) ? meta.subjectSlug.toUpperCase() : meta.subjectName,
              }}
            /></div> : null}
          </div>
          {roughOpen ? (
            <RoughWorkPanel storageKey={`rough:${setId}`} onClose={() => setRoughOpen(false)} />
          ) : null}
          </div>

          {/* An OPPE paper moves between questions from its list on the left, as the OPPE screen does. */}
          {/* The CBT action bar, pinned under the question. We save as you go,
              so "Save & Next" advances — but the label is what students' hands
              expect. */}
          {oppeList ? null : (
          <div className="shrink-0 border-t border-rule bg-surface px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:px-5 sm:pb-3">
            <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-2">
              <ReportButton questionId={question.id} isSignedIn={isSignedIn} />
              <Calculator phoneButton="bar" />
              <ResourcesButton items={resources} subject={meta.subjectName} />
              <RoughWorkButton open={roughOpen} onToggle={() => setRoughOpen((open) => !open)} />
              {!graded && !learning ? (
                <button
                  type="button"
                  onClick={() => {
                    toggleMarked(question.id)
                    if (!last) goTo(index + 1)
                  }}
                  className={buttonClass('outline', 'md', isMarked ? '!border-pal-marked !bg-pal-marked/25' : '')}
                >
                  <BookmarkSimple size={16} weight={isMarked ? 'fill' : 'regular'} aria-hidden="true" />
                  <span className="hidden sm:inline">{isMarked ? 'Unmark' : 'Mark for Review'} &amp; Next</span>
                  <span className="sm:hidden">{isMarked ? 'Unmark' : 'Mark'}</span>
                </button>
              ) : null}
              {!graded ? (
                <button
                  type="button"
                  onClick={() => (checkedHere ? tryAgain(question.id) : clearResponse(question.id))}
                  disabled={!answered}
                  className={buttonClass('ghost', 'md')}
                >
                  <span>
                    Clear<span className="hidden sm:inline"> Response</span>
                  </span>
                </button>
              ) : null}

              <div className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => goTo(index - 1)}
                  disabled={index === 0}
                  className={buttonClass('outline', 'md')}
                  aria-label="Previous question"
                >
                  <ArrowLeft size={16} aria-hidden="true" />
                  <span className="hidden sm:inline">Previous</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    last && lockedNumbers.length === 0
                      ? graded || learning
                        ? null
                        : submitDialog.current?.showModal()
                      : goTo(index + 1)
                  }
                  disabled={last && (graded !== null || learning) && lockedNumbers.length === 0}
                  className={buttonClass('primary', 'md')}
                >
                  {graded || learning ? (
                    'Next'
                  ) : last ? (
                    'Save & Submit'
                  ) : (
                    <>
                      <span className="sm:hidden">Next</span>
                      <span className="hidden sm:inline">Save &amp; Next</span>
                    </>
                  )}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
          )}
        </main>

        {/* The palette pane, from `lg` up: on the left for an OPPE paper, as on the OPPE screen. */}
        {oppeList ? null : <aside className="hidden w-[21.25rem] shrink-0 border-l border-rule lg:block">{palettePane}</aside>}
      </div>

      {/* The question's discussion, from the right. From `lg` it takes exactly
          the palette's column, so the question stays whole beside it; narrower
          screens get a veil to tap away, and a phone gives it the screen. */}
      {showAnswers && discussionOpen ? (
        <button
          type="button"
          aria-label="Close the discussion"
          onClick={() => setDiscussionOpen(false)}
          className="fixed inset-x-0 top-16 bottom-0 z-30 bg-ink/10 lg:hidden"
        />
      ) : null}
      {showAnswers ? (
        <aside
          id="discussion-panel"
          aria-label={`Discussion on question ${question.number}`}
          inert={!discussionOpen}
          className={`fixed top-16 right-0 bottom-0 z-40 flex w-full flex-col border-l border-rule bg-surface transition-transform duration-200 ease-out sm:w-[26.25rem] lg:w-[21.25rem] ${
            discussionOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-3">
            <h2 className="text-ui text-ink">Discussion</h2>
            <button
              type="button"
              onClick={() => setDiscussionOpen(false)}
              aria-label="Close the discussion"
              className="flex h-10 w-10 items-center justify-center rounded-control text-ink-muted hover:bg-surface-2 hover:text-ink"
            >
              <X size={18} />
            </button>
          </div>
          {discussionOpen ? (
            <DiscussionThread
              key={question.id}
              questionId={question.id}
              isSignedIn={isSignedIn}
              onCount={(count) => setDiscussionCounts((current) => ({ ...current, [question.id]: count }))}
            />
          ) : null}
        </aside>
      ) : null}

      {/* Below `lg` the same pane is a bottom sheet. */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Question palette">
          <button
            type="button"
            aria-label="Close the palette"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-ink/40"
          />
          <div className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-card bg-surface">
            <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3">
              {review ? <span className="text-ui text-ink">{review.label ?? 'Mistakes'}</span> : <ModeSwitch setId={setId} mode={mode} isSignedIn={isSignedIn} className="flex" />}
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close"
                className="flex h-11 w-11 items-center justify-center rounded-control text-ink-muted hover:bg-surface-2"
              >
                <X size={20} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{cloneElement(palettePane, { musicRef: undefined, sponsor: undefined })}</div>
          </div>
        </div>
      ) : null}

      {/* Submit: the CBT's own summary, then a deliberate confirm. */}
      <dialog
        ref={submitDialog}
        aria-labelledby="submit-title"
        className="m-auto w-[min(480px,calc(100vw-2rem))] rounded-card border border-rule bg-surface p-0 text-ink backdrop:bg-ink/40"
      >
        <div className="px-5 pt-5 pb-4">
          <h2 id="submit-title" className="text-card font-medium">
            Submit this paper?
          </h2>
          <p className="mt-1 text-ui text-ink-muted">
            You cannot change your answers after submitting.
          </p>
          <dl className="mt-4 flex flex-col gap-2">
            {PALETTE_ORDER.map((state) => (
              <div key={state} className="flex items-center justify-between gap-3 text-ui">
                <dt className="text-ink-muted">{PALETTE_LEGEND[state]}</dt>
                <dd className="tabular-nums">{counts[state]}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="flex justify-end gap-2 border-t border-rule px-5 py-4">
          <button type="button" onClick={() => submitDialog.current?.close()} className={buttonClass('outline', 'md')}>
            Keep going
          </button>
          <button type="button" onClick={submit} disabled={submitting || submitWait > 0} className={buttonClass('primary', 'md')}>
            {submitting ? 'Marking…' : 'Submit paper'}
          </button>
        </div>
      </dialog>

      <dialog
        ref={instructionsDialog}
        aria-labelledby="instructions-title"
        className="m-auto w-[min(560px,calc(100vw-2rem))] rounded-card border border-rule bg-surface p-0 text-ink backdrop:bg-ink/40"
      >
        <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-4">
          <h2 id="instructions-title" className="text-card font-medium">
            Instructions
          </h2>
          <button
            type="button"
            onClick={() => instructionsDialog.current?.close()}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-control text-ink-muted hover:bg-surface-2"
          >
            <X size={18} />
          </button>
        </div>
        <div className="px-5 py-4">
          <p className="text-ui text-ink-muted">
            The palette shows the status of every question. Pick a number to go straight to it.
          </p>
          <div className="mt-4">
            <PaletteLegend questions={questions} stateFor={stateFor} />
          </div>
          <ul className="mt-5 flex list-disc flex-col gap-1.5 pl-5 text-ui text-ink-muted">
            <li>Save &amp; Next moves to the next question. Answers are saved as you go.</li>
            <li>Mark for Review &amp; Next flags the question to come back to. A flagged answer still counts.</li>
            <li>Clear Response removes your answer to the question on screen.</li>
            <li>The ← and → keys move to the previous and next question.</li>
          </ul>
        </div>
      </dialog>
    </div>
  )
}

/** Exam and learning mode, as a two-way switch. */
function ModeSwitch({
  setId,
  mode,
  isSignedIn,
  className = '',
}: {
  setId: string
  mode: 'exam' | 'learning'
  isSignedIn: boolean
  className?: string
}) {
  const { openSignIn } = useSignIn()
  const item = (active: boolean) =>
    `flex h-9 items-center rounded-[8px] border px-3 text-meta transition-colors ${
      active ? 'border-rule bg-surface text-ink' : 'border-transparent text-ink-muted hover:text-ink'
    }`
  return (
    <nav aria-label="Mode" className={`${className} items-center gap-0.5 rounded-control bg-surface-2 p-0.5`}>
      {isSignedIn ? (
        <Link href={`/practice/${setId}`} aria-current={mode === 'exam' ? 'page' : undefined} className={item(mode === 'exam')}>
          Exam
        </Link>
      ) : (
        // The timed exam is for signed-in students: its attempt is saved and marked.
        <button type="button" onClick={() => openSignIn(`/practice/${setId}`)} className={item(false)}>
          Exam
        </button>
      )}
      <Link
        href={`/practice/${setId}?mode=learning`}
        aria-current={mode === 'learning' ? 'page' : undefined}
        className={item(mode === 'learning')}
      >
        Learning
      </Link>
    </nav>
  )
}

/**
 * The palette pane: the question palette, and pinned under it the legend and
 * the discussion. The paper's name and details are already in the header.
 */
/** The OPPE screen's question list: sections, then each question's number and title with its status. */
function QuestionList({
  sections,
  stateFor,
  activeId,
  onJump,
}: {
  sections: { name: string | null; note?: string | null; items: { id: string; number: number; title: string }[] }[]
  stateFor: (id: string) => PaletteState
  activeId: string
  onJump: (id: string) => void
}) {
  // Each topic opens and closes like a tab; the one holding the open question starts open.
  const [open, setOpen] = useState<Set<number>>(() => new Set([Math.max(0, sections.findIndex((s) => s.items.some((q) => q.id === activeId)))]))
  const toggle = (i: number) =>
    setOpen((now) => {
      const next = new Set(now)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  return (
    <div className="-mx-5 -mt-5 flex flex-col">
      {sections.map((section, i) => (
        <div key={section.name ?? i} className="border-b border-rule">
          {section.name ? (
            <button
              type="button"
              onClick={() => toggle(i)}
              aria-expanded={open.has(i)}
              className="flex w-full items-center justify-between gap-2 px-5 py-3 text-left text-meta font-medium text-ink transition-colors hover:bg-surface-2"
            >
              <span className="min-w-0">
                <span className="block truncate">{section.name}</span>
                {section.note ? <span className="block text-micro font-normal text-ink-muted">{section.note}</span> : null}
              </span>
              <CaretDown size={16} aria-hidden="true" className={`shrink-0 text-ink-muted transition-transform ${open.has(i) ? 'rotate-180' : ''}`} />
            </button>
          ) : null}
          <ol hidden={Boolean(section.name) && !open.has(i)} className="pb-1">
            {section.items.map((item) => {
              const active = item.id === activeId
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onJump(item.id)}
                    aria-current={active ? 'step' : undefined}
                    className={`flex w-full items-center gap-3 border-l-2 px-5 py-2 text-left text-meta transition-colors ${
                      active ? 'border-accent bg-accent-soft text-ink' : 'border-transparent text-ink-muted hover:bg-surface-2 hover:text-ink'
                    }`}
                  >
                    <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${legendClasses(stateFor(item.id)).disc}`} />
                    <span className="shrink-0 tabular-nums">Q{item.number}</span>
                    <span className="min-w-0 truncate">{item.title}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </div>
  )
}

function PalettePane({
  questions,
  stateFor,
  verdictFor,
  activeId,
  onJump,
  discussion,
  footer,
  list,
  musicRef,
  sponsor,
}: {
  questions: { id: string; number: number }[]
  stateFor: (id: string) => PaletteState
  verdictFor: (id: string) => 'correct' | 'incorrect' | null
  activeId: string
  onJump: (id: string) => void
  /** The Discussion tab, when answers are showing. */
  discussion?: { count: number | undefined; open: boolean; onToggle: () => void }
  footer: React.ReactNode
  /** The place the study music's small card is drawn in (the left section of an OPPE paper); nothing shows while it is empty. */
  musicRef?: (element: HTMLDivElement | null) => void
  sponsor?: React.ReactNode
  /** OPPE papers: the questions by section, with their titles, as the OPPE screen lists them. */
  list?: { name: string | null; note?: string | null; items: { id: string; number: number; title: string }[] }[]
}) {
  const [legendOpen, setLegendOpen] = useState(false)
  const legendId = useId()
  const counts = questions.reduce<Record<PaletteState, number>>(
    (tally, q) => {
      tally[stateFor(q.id)] += 1
      return tally
    },
    { not_visited: 0, visited: 0, answered: 0, review: 0, answered_review: 0 },
  )

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
        {list ? null : <p className="mb-3 text-meta text-ink-muted">Choose a question</p>}
        {list ? (
          <QuestionList sections={list} stateFor={stateFor} activeId={activeId} onJump={onJump} />
        ) : (
          <VerdictAwarePalette
            questions={questions}
            stateFor={stateFor}
            verdictFor={verdictFor}
            activeId={activeId}
            onJump={onJump}
          />
        )}
      </div>

      {musicRef ? <div ref={musicRef} className="shrink-0 px-3 pb-3 empty:hidden" /> : null}

      {sponsor ? <div className="shrink-0 px-3 pb-3 [@media(max-height:639px)]:hidden">{sponsor}</div> : null}

      {/* Pinned under the palette, so neither has to be scrolled to: the
          legend, folded to its two main counts and opening upward, and the
          question's discussion last. */}
      <div className="relative shrink-0 border-t border-rule">
        <div
          id={legendId}
          inert={!legendOpen}
          className={`absolute inset-x-0 bottom-full z-10 border-t border-rule bg-surface px-5 py-4 transition duration-150 ease-out ${
            legendOpen ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0'
          }`}
        >
          <PaletteLegend questions={questions} stateFor={stateFor} />
        </div>

        <button
          type="button"
          onClick={() => setLegendOpen((open) => !open)}
          aria-expanded={legendOpen}
          aria-controls={legendId}
          aria-label={`${PALETTE_LEGEND.answered} ${counts.answered}, ${PALETTE_LEGEND.visited} ${counts.visited}. ${
            legendOpen ? 'Hide' : 'Show'
          } every status`}
          className="flex w-full items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-surface-2"
        >
          {(['answered', 'visited'] as const).map((state) => {
            const { disc, tick } = legendClasses(state)
            return (
              <span key={state} className="flex items-center gap-2 text-meta text-ink-muted">
                <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${disc}`}>
                  <Check size={11} weight="bold" className={tick} />
                </span>
                {PALETTE_LEGEND[state]}
              </span>
            )
          })}
          <CaretUp
            size={16}
            aria-hidden="true"
            className={`ml-auto shrink-0 text-ink-muted transition-transform ${legendOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {discussion ? (
          <button
            type="button"
            onClick={discussion.onToggle}
            aria-expanded={discussion.open}
            aria-controls="discussion-panel"
            className="flex w-full items-center gap-2 border-t border-rule px-5 py-3 text-left text-meta text-ink-muted transition-colors hover:bg-surface-2"
          >
            <ChatCircleText size={18} aria-hidden="true" className="shrink-0" />
            Discussion
            {/* A badge, as for notifications — and, like one, only when
                there is something there. */}
            {discussion.count ? (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-incorrect px-1.5 text-[0.75rem] leading-none text-on-solid tabular-nums">
                {discussion.count > 99 ? '99+' : discussion.count}
              </span>
            ) : null}
            <CaretRight size={16} aria-hidden="true" className="ml-auto shrink-0 text-ink-muted" />
          </button>
        ) : null}
      </div>

      {footer ? <div className="shrink-0 border-t border-rule px-5 py-4">{footer}</div> : null}
    </div>
  )
}

/**
 * After marking, a box shows the verdict — green right, red wrong — instead of
 * the working state; before it, the palette is exactly the CBT's.
 */
function VerdictAwarePalette({
  questions,
  stateFor,
  verdictFor,
  activeId,
  onJump,
}: {
  questions: { id: string; number: number }[]
  stateFor: (id: string) => PaletteState
  verdictFor: (id: string) => 'correct' | 'incorrect' | null
  activeId: string
  onJump: (id: string) => void
}) {
  const anyVerdict = questions.some((q) => verdictFor(q.id) !== null)
  if (!anyVerdict) {
    return <QuestionPalette questions={questions} stateFor={stateFor} activeId={activeId} onJump={onJump} />
  }
  return (
    <ol className="grid grid-cols-5 gap-2.5">
      {questions.map((q) => {
        const verdict = verdictFor(q.id)
        const active = q.id === activeId
        return (
          <li key={q.id}>
            <button
              type="button"
              onClick={() => onJump(q.id)}
              aria-current={active ? 'step' : undefined}
              aria-label={`Question ${q.number}, ${verdict ?? 'not auto-marked'}`}
              className={`flex h-11 w-full items-center justify-center rounded-control border text-ui  tabular-nums ${
                verdict === 'correct'
                  ? 'border-correct bg-correct text-on-solid'
                  : verdict === 'incorrect'
                    ? 'border-incorrect bg-incorrect text-on-solid'
                    : 'border-rule-strong bg-surface text-ink'
              } ${active ? 'ring-2 ring-pal-current ring-offset-2 ring-offset-surface' : ''}`}
            >
              {q.number}
            </button>
          </li>
        )
      })}
    </ol>
  )
}

/** After an unsaved (signed-out) attempt: the score, and where to go next. */
/** The Solution tab of a coding question for someone signed out: locked until they sign in. */
function LockedSolution({ onSignIn }: { onSignIn: () => void }) {
  return (
    <EmptyState
      art="sign-in-required"
      size="sm"
      title="The solution is locked"
      actions={
        <button type="button" onClick={onSignIn} className={buttonClass('primary', 'md')}>
          Sign in to unlock
        </button>
      }
    >
      Sign in with Google to see the solution.
    </EmptyState>
  )
}

function GradedBanner({ graded, isSignedIn }: { graded: GradeResponse; isSignedIn: boolean }) {
  const percentage = graded.maxScore > 0 ? Math.round((graded.score / graded.maxScore) * 100) : 0
  return (
    <div className="mb-6 rounded-card border border-rule bg-surface-2 px-5 py-4">
      <p className="label">Your score</p>
      <p className="mt-1 text-[1.75rem] leading-tight font-medium text-ink tabular-nums">
        {graded.score}
        <span className="text-card font-normal text-ink-faint"> / {graded.maxScore}</span>
        <span className="ml-3 text-card text-ink-muted">{percentage}%</span>
      </p>
      <p className="mt-1 text-ui text-ink-muted tabular-nums">
        {graded.correctCount} correct of {graded.autoMarkedCount} marked automatically
        {graded.manualCount > 0 ? ` · ${graded.manualCount} written, compare with the solution` : ''}
      </p>
      {!isSignedIn ? (
        <p className="mt-2 text-ui text-ink-muted">
          <SignInLink />{' '}
          to save attempts and see the full analysis.
        </p>
      ) : null}
    </div>
  )
}

/**
 * In learning mode nothing has been submitted, but the answer key should still
 * show. Build the same shape the marker produces, without a verdict.
 */
function learningModeResult(question: QuestionWithOptions): QuestionResult {
  return {
    questionId: question.id,
    isCorrect: null,
    marksAwarded: 0,
    autoMarked: false,
    correctOptionIds: question.options.filter((o) => o.is_correct).map((o) => o.id),
    correctAnswer: question.correct_answer,
  }
}

// ---------------------------------------------------------------------------
// Saved draft
// ---------------------------------------------------------------------------

interface Draft {
  responses: Record<string, AnswerResponse>
  marked: string[]
}

const EMPTY_DRAFT = '{}'

function subscribeToDraft(onChange: () => void) {
  // Cross-tab only; `storage` does not fire in the tab that wrote the value,
  // which is what stops this from looping against our own save effect.
  window.addEventListener('storage', onChange)
  return () => window.removeEventListener('storage', onChange)
}

function readDraft(storageKey: string): string {
  try {
    return localStorage.getItem(storageKey) ?? EMPTY_DRAFT
  } catch {
    return EMPTY_DRAFT
  }
}

function parseDraft(json: string): Draft {
  try {
    const parsed = JSON.parse(json) as Partial<Draft>
    return { responses: parsed.responses ?? {}, marked: parsed.marked ?? [] }
  } catch {
    return { responses: {}, marked: [] }
  }
}
