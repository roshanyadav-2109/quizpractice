'use client'

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { SOLVE_MS, SOLVE_MS_REDUCED, SOLVE_STEPS, markSolved, wasSolved } from '@/lib/solve-reveal'
import { loadSolutions } from './LazySolutionPanel'

/**
 * A few seconds of "working out the solution" before a question's solution opens, then the solution itself.
 *
 * - It plays once per question in a tab; coming back to the question shows the solution at once.
 * - The solution is fetched, and drawn behind the scenes, while it plays, so it opens fully formed.
 * - A question with no explanation skips it: there is nothing to work out, and five seconds before "No explanation
 *   yet" would only be a wait.
 * - Whoever asked their device for less motion gets a short one.
 *
 * The picture is one CSS clock (`--solve-ms`, styles in globals.css); the only script here is the timer that ends it
 * and the hand-over. It says what is happening ("Working out the solution"), not who wrote the explanation:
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
            <div
              role="status"
              aria-live="polite"
              aria-label="Working out the solution"
              className="rounded-card border border-rule bg-surface px-5 py-5"
            >
              <p className="label">Solution</p>

              <div className="qs-solve-steps mt-3 text-ui font-medium" aria-hidden="true">
                {SOLVE_STEPS.map((label, index) => (
                  <span key={label} className="qs-solve-step" style={{ '--n': index } as CSSProperties}>
                    <span className="qs-solve-text">{label}</span>
                  </span>
                ))}
              </div>

              <div className="qs-solve-rail mt-4" aria-hidden="true">
                {SOLVE_STEPS.map((label, index) => (
                  <span key={label} className="qs-solve-seg">
                    <i style={{ '--n': index } as CSSProperties} />
                  </span>
                ))}
              </div>

              <div className="mt-6 flex flex-col gap-2.5" aria-hidden="true">
                {[94, 81, 88, 56].map((width, index) => (
                  <span key={index} className="qs-solve-line" style={{ width: `${width}%`, '--n': index } as CSSProperties} />
                ))}
              </div>
            </div>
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
        <div>{children}</div>
      </div>
    </div>
  )
}
