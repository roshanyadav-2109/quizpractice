/**
 * The few seconds of "working out the solution" shown when a student opens a question's solution
 * (components/question/SolvingReveal). Kept free of React so the timing is testable.
 */

/** How long the solving screen runs, in milliseconds. */
export const SOLVE_MS = 4000

/** Shortened for people who asked their device for less motion: nothing to watch, so nothing to wait for. */
export const SOLVE_MS_REDUCED = 600

/** What the screen says it is doing, in order, spread evenly over the time. */
export const SOLVE_STEPS = [
  'Reading the question',
  'Thinking',
  'Thinking harder, stroking an imaginary beard',
  'Writing it up',
] as const

/**
 * Questions whose solving screen has already run in this tab. It plays once per question: coming back to a question
 * (next, previous, a reload of the palette) shows its solution at once, as a student who has already waited expects.
 */
const solved = new Set<string>()

export function wasSolved(questionId: string): boolean {
  return solved.has(questionId)
}

export function markSolved(questionId: string): void {
  solved.add(questionId)
}

/** For tests only. */
export function resetSolvedForTests(): void {
  solved.clear()
}
