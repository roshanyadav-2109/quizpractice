'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { SOLVE_MS, SOLVE_MS_REDUCED, markSolved, wasSolved } from '@/lib/solve-reveal'
import { loadSolutions } from './LazySolutionPanel'
import { ThinkingLine } from './ThinkingLine'
import { typeOut } from './type-out'

/**
 * A few seconds of "working out the solution" before a question's solution opens, then the solution itself.
 *
 * - It plays once per question in a tab; coming back to the question shows the solution at once.
 * - The solution is fetched, and drawn behind the scenes, while it plays, so it opens fully formed.
 * - A question with no explanation skips it: there is nothing to work out, and five seconds before "No explanation
 *   yet" would only be a wait.
 * - Whoever asked their device for less motion gets a short one.
 *
 * The wait is an open line (ThinkingLine, styles in globals.css): no card, no loading bars. Then the solution is typed
 * onto the page (type-out.ts). The line It says what is happening ("Working out the solution"), not who wrote the explanation:
 * explanations are written by people as well as generated, and the label on the solution still says which.
 */
export function SolvingReveal({ questionId, children }: { questionId: string; children: ReactNode }) {
  // solving -> opening (the screen folds away, the solution unfolds) -> done (plain, nothing clipped)
  const [phase, setPhase] = useState<'solving' | 'opening' | 'done'>(() => (wasSolved(questionId) ? 'done' : 'solving'))
  const [length] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? SOLVE_MS_REDUCED
      : SOLVE_MS,
  )

  // A solution that has just been worked out is typed onto the page; one seen before is simply there.
  const [waited] = useState(() => !wasSolved(questionId))
  const solution = useRef<HTMLDivElement>(null)
  const typing = waited && phase !== 'solving' && length === SOLVE_MS
  useLayoutEffect(() => {
    if (!typing || !solution.current) return
    return typeOut(solution.current)
  }, [typing])

  const open = () => {
    markSolved(questionId)
    setPhase((now) => (now === 'solving' ? 'opening' : now))
  }
  // The latest `open` for the timers below, which are set up once.
  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  })

  useEffect(() => {
    if (phase !== 'solving') return
    let alive = true
    const timer = window.setTimeout(() => openRef.current(), length)
    // Fetch the solution now; if the question has none, drop the screen at once.
    void loadSolutions(questionId).then((rows) => {
      if (alive && (!rows || rows.length === 0)) openRef.current()
    })
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [phase, questionId, length])

  // The hand-over takes about 0.6 s; this settles it even where transitions never report an end.
  useEffect(() => {
    if (phase !== 'opening') return
    const timer = window.setTimeout(() => setPhase('done'), 800)
    return () => window.clearTimeout(timer)
  }, [phase])

  const shut = phase === 'solving'
  return (
    <div className="qs-solve" style={{ '--solve-ms': `${length}ms` } as CSSProperties}>
      {phase !== 'done' ? (
        <div className="qs-solve-pane" data-shut={phase === 'opening'} data-clip="true" key="solving">
          <div>
            <ThinkingLine />
          </div>
        </div>
      ) : null}

      <div
        className="qs-solve-pane qs-solve-pane-solution"
        data-shut={shut}
        data-clip={phase === 'opening'}
        key="solution"
        // Behind the scenes while it plays: not read out, not focusable, until it opens.
        inert={shut}
        aria-hidden={shut}
      >
        <div ref={solution}>{children}</div>
      </div>
    </div>
  )
}
