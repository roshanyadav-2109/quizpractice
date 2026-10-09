import type { AnswerResponse, QuestionWithOptions } from '@/types/db'

/**
 * Marking rules.
 *
 * Deliberately conservative, because a practice site that reports a wrong score
 * is worse than one that reports no score. Where a real paper's marking scheme
 * is not something we can know from the question data, we do not invent one:
 *
 *  - mcq        exact option match, negative marking applied when configured
 *  - msq        every correct option and nothing else: full marks; only some of the correct options and
 *               no wrong one: that share of the marks (two of three: two thirds), marked partly correct;
 *               any wrong option, even beside right ones: zero, never negative
 *  - numerical  within answer_tolerance (default 0), inclusive
 *  - programming the share of its test cases that passed on the last Submit (in the
 *               student's browser), times the marks; code never submitted scores zero
 *  - subjective is never auto-marked; it is excluded from the score entirely
 *    rather than counted as wrong
 */

export interface QuestionResult {
  questionId: string
  isCorrect: boolean | null
  marksAwarded: number
  autoMarked: boolean
  correctOptionIds: string[]
  correctAnswer: string | null
  /** Some of the answer, not all: an MSQ with only some of its correct options, a program passing some tests. */
  partial?: boolean
}

/**
 * Negating a zero gives -0, which then leaks into the UI as "-0" and into the
 * database as a negative zero. Return a true zero when there is no penalty.
 */
function penalty(question: { negative_marks: number }): number {
  const value = Number(question.negative_marks ?? 0)
  return value > 0 ? -value : 0
}

export function isAutoMarkable(question: { type: string }): boolean {
  return question.type === 'mcq' || question.type === 'msq' || question.type === 'numerical' || question.type === 'programming'
}

export function selectedOptionIds(response: AnswerResponse | null | undefined): string[] {
  if (response && 'option_ids' in response && Array.isArray(response.option_ids)) {
    return response.option_ids
  }
  return []
}

export function responseValue(response: AnswerResponse | null | undefined): string | null {
  if (response && 'value' in response && typeof response.value === 'string') {
    return response.value
  }
  if (response && 'text' in response && typeof response.text === 'string') {
    return response.text
  }
  return null
}

export function isAnswered(response: AnswerResponse | null | undefined): boolean {
  if (!response) return false
  if ('option_ids' in response) return response.option_ids.length > 0
  if ('value' in response) return response.value.trim().length > 0
  if ('text' in response) return response.text.trim().length > 0
  // A program counts once it has been submitted against the tests; typed (or starter) code alone
  // does not, as on the OPPE portal.
  if ('code' in response) return response.total > 0
  return false
}

/** Digits and exponents beyond these are not an answer someone typed; such input is compared in floating point, as before. */
const MAX_DIGITS = 40
const MAX_EXPONENT = 40

/**
 * A plain decimal number as typed or stored ("0.375", "-4", ".5", "5.", "+2", "1.5e-3"), exactly: an integer and a power of
 * ten. Null for anything else.
 */
function exactDecimal(text: string): { digits: bigint; exponent: number } | null {
  const match = /^\s*([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?\s*$/.exec(text)
  if (!match) return null
  const whole = match[2] ?? ''
  const fraction = match[3] ?? ''
  if (!whole && !fraction) return null
  if (whole.length + fraction.length > MAX_DIGITS) return null
  const written = match[4] ? Number(match[4]) : 0
  if (Math.abs(written) > MAX_EXPONENT) return null
  const digits = BigInt(whole + fraction)
  return { digits: match[1] === '-' ? -digits : digits, exponent: written - fraction.length }
}

/**
 * Is |answer − expected| ≤ tolerance, compared exactly in decimal? A range end must count as inside the range: in floating
 * point 0.375 − 0.371 comes out as 0.0040000000000000036, so "0.371 to 0.379" (stored as 0.375 ± 0.004) would refuse 0.371.
 * Null when one of the three is not a plain decimal number; the caller then compares in floating point.
 */
export function withinExactly(answer: string, expected: string, tolerance: string): boolean | null {
  const a = exactDecimal(answer)
  const e = exactDecimal(expected)
  const t = exactDecimal(tolerance)
  if (!a || !e || !t) return null
  const unit = Math.min(a.exponent, e.exponent, t.exponent)
  const scaled = (value: { digits: bigint; exponent: number }) => value.digits * BigInt(10) ** BigInt(value.exponent - unit)
  const gap = scaled(a) - scaled(e)
  return (gap < BigInt(0) ? -gap : gap) <= scaled(t)
}

export function gradeQuestion(
  question: QuestionWithOptions,
  response: AnswerResponse | null | undefined,
): QuestionResult {
  const correctOptionIds = question.options
    .filter((option) => option.is_correct)
    .map((option) => option.id)

  const base: QuestionResult = {
    questionId: question.id,
    isCorrect: null,
    marksAwarded: 0,
    autoMarked: false,
    correctOptionIds,
    correctAnswer: question.correct_answer,
  }

  if (!isAutoMarkable(question)) return base
  base.autoMarked = true

  if (!isAnswered(response)) {
    // Unanswered is zero, never negative — negative marking applies to a wrong
    // attempt, not to leaving a question blank.
    base.isCorrect = false
    return base
  }

  if (question.type === 'msq') {
    const correct = new Set(correctOptionIds)
    const selected = [...new Set(selectedOptionIds(response))]
    const right = selected.filter((id) => correct.has(id)).length
    const wrong = selected.length - right
    base.isCorrect = false
    if (wrong > 0 || right === 0 || correct.size === 0) return base
    if (right === correct.size) {
      base.isCorrect = true
      base.marksAwarded = Number(question.marks)
      return base
    }
    base.partial = true
    base.marksAwarded = Math.round(((Number(question.marks) * right) / correct.size) * 100) / 100
    return base
  }

  if (question.type === 'mcq') {
    const selected = [...new Set(selectedOptionIds(response))].sort()
    const correct = [...correctOptionIds].sort()
    const matches =
      selected.length === correct.length &&
      selected.every((id, index) => id === correct[index])

    base.isCorrect = matches
    base.marksAwarded = matches
      ? Number(question.marks)
      : penalty(question)
    return base
  }

  if (question.type === 'programming') {
    const checked = response && 'code' in response ? response : null
    const fraction = checked && checked.total > 0 ? Math.min(1, checked.passed / checked.total) : 0
    base.isCorrect = fraction === 1
    base.partial = fraction > 0 && fraction < 1
    base.marksAwarded = Math.round(Number(question.marks) * fraction * 100) / 100
    return base
  }

  // numerical
  const raw = responseValue(response)
  const submitted = raw === null ? Number.NaN : Number(raw.trim())
  const expected = Number(question.correct_answer)

  if (!Number.isFinite(submitted) || !Number.isFinite(expected)) {
    base.isCorrect = false
    base.marksAwarded = penalty(question)
    return base
  }

  const tolerance = Number(question.answer_tolerance ?? 0)
  const exact = withinExactly(raw ?? '', String(question.correct_answer), String(question.answer_tolerance ?? 0))
  const matches = exact ?? Math.abs(submitted - expected) <= tolerance

  base.isCorrect = matches
  base.marksAwarded = matches ? Number(question.marks) : penalty(question)
  return base
}

export interface GradedAttempt {
  results: QuestionResult[]
  score: number
  maxScore: number
  correctCount: number
  autoMarkedCount: number
  manualCount: number
}

/** A section where only the best few answers count, as OPPE's "Solve any one" of two. */
export interface BestOfGroup {
  questionIds: string[]
  bestOf: number
}

export function gradeAttempt(
  questions: QuestionWithOptions[],
  responses: Record<string, AnswerResponse | null | undefined>,
  bestOf: BestOfGroup[] = [],
): GradedAttempt {
  const results = questions.map((question) => gradeQuestion(question, responses[question.id]))

  const autoMarked = results.filter((result) => result.autoMarked)
  let score = autoMarked.reduce((sum, result) => sum + result.marksAwarded, 0)
  let maxScore = questions
    .filter((question) => isAutoMarkable(question))
    .reduce((sum, question) => sum + Number(question.marks), 0)

  // In a best-of section only the k highest-scoring answers count, and the section is out of its
  // k highest-marked questions, so the paper has the same total for everyone.
  for (const group of bestOf) {
    const members = questions.filter((q) => group.questionIds.includes(q.id) && isAutoMarkable(q))
    const k = Math.floor(group.bestOf)
    if (k < 1 || k >= members.length) continue
    const earned = members.map((q) => results.find((r) => r.questionId === q.id)!.marksAwarded).sort((a, b) => b - a)
    const marks = members.map((q) => Number(q.marks)).sort((a, b) => b - a)
    score += earned.slice(0, k).reduce((a, b) => a + b, 0) - earned.reduce((a, b) => a + b, 0)
    maxScore += marks.slice(0, k).reduce((a, b) => a + b, 0) - marks.reduce((a, b) => a + b, 0)
  }

  return {
    results,
    score: Number(score.toFixed(2)),
    maxScore: Number(maxScore.toFixed(2)),
    correctCount: autoMarked.filter((result) => result.isCorrect).length,
    autoMarkedCount: autoMarked.length,
    manualCount: results.length - autoMarked.length,
  }
}
