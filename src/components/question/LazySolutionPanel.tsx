'use client'

import { Suspense, use } from 'react'
import { SolutionPanel, type SolutionView } from './SolutionPanel'
import type { QuestionWithAnswerData } from './QuestionWithAnswer'

/** Each question's explanations, fetched at most once per tab. */
const loaded = new Map<string, Promise<SolutionView[] | null>>()

/**
 * How long a failed request is remembered. React asks again every time the panel redraws, so a failure that was
 * forgotten at once (a sign-in needed, a paper not opened, a dropped connection) made each redraw send a new
 * request, which failed and redrew again: a browser sent 159 requests in 8 seconds and got its address banned.
 */
const FAILURE_MEMORY_MS = 30_000

/** Shared with the video dock, so the two never fetch the same question twice. */
export function loadSolutions(questionId: string): Promise<SolutionView[] | null> {
  let request = loaded.get(questionId)
  if (!request) {
    request = fetch(`/api/solutions/${questionId}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((body: { solutions: SolutionView[] }) => body.solutions)
      .catch(() => {
        // Keep the failure for a while so a redraw gets the same answer without another request, then forget it,
        // so opening the question again later tries again.
        setTimeout(() => loaded.delete(questionId), FAILURE_MEMORY_MS)
        return null
      })
    loaded.set(questionId, request)
  }
  return request
}

/**
 * A question's explanations, loaded only once its answer is opened — a paper
 * of sixteen questions no longer brings sixteen explanations with it.
 */
export function LazySolutionPanel({
  questionId,
  showKind = true,
  question = null,
}: {
  questionId: string
  showKind?: boolean
  /** The question, so a board drawing that had the question card behind its ink can draw it there. */
  question?: QuestionWithAnswerData | null
}) {
  return (
    <Suspense
      fallback={<div aria-label="Loading the explanation" className="h-24 animate-pulse rounded-card bg-surface-2" />}
    >
      <Solutions questionId={questionId} showKind={showKind} question={question} />
    </Suspense>
  )
}

function Solutions({ questionId, showKind, question }: { questionId: string; showKind: boolean; question: QuestionWithAnswerData | null }) {
  const solutions = use(loadSolutions(questionId))
  if (solutions === null) {
    return (
      <p className="text-ui text-ink-muted">
        The explanation could not be loaded. Check your connection, then open the question again.
      </p>
    )
  }
  // Students see the explanation, not who wrote it; the video plays from the
  // dock at the bottom left of the question (SolutionVideoDock).
  return (
    <SolutionPanel
      solutions={solutions}
      showAuthor={false}
      videoInline={false}
      showKind={showKind}
      question={question}
      questionId={questionId}
    />
  )
}
