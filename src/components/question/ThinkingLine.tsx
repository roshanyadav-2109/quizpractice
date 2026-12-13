'use client'

import { useEffect, useState } from 'react'
import { SOLVE_MS, SOLVE_STEPS } from '@/lib/solve-reveal'

/** How long one letter of the status takes to appear. */
const KEY_MS = 28

/**
 * What the student watches while the solution is "worked out": a magnifying glass reading a sheet of paper (a pencil
 * writing on it by the end), and beside it a line that types itself, one thought after another.
 */
export function ThinkingLine() {
  const [now, setNow] = useState({ step: 0, letters: 0 })

  useEffect(() => {
    const started = performance.now()
    const each = SOLVE_MS / SOLVE_STEPS.length
    const timer = window.setInterval(() => {
      const spent = performance.now() - started
      const step = Math.min(SOLVE_STEPS.length - 1, Math.floor(spent / each))
      const letters = Math.min(SOLVE_STEPS[step].length, Math.floor((spent - step * each) / KEY_MS))
      setNow((was) => (was.step === step && was.letters === letters ? was : { step, letters }))
    }, KEY_MS)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <div role="status" aria-label="Working out the solution" className="flex items-center gap-3 py-2">
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true" className="shrink-0 overflow-visible text-ink">
        {/* The sheet, with its corner folded and a few lines of writing. */}
        <path d="M7 4h18l7 7v25H7z" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M25 4v7h7" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M12 15h12M12 20h15M12 25h10M12 30h13" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.5" strokeLinecap="round" />
        <g className="qs-think-glass" style={{ transformOrigin: '15px 17px' }}>
          <circle cx="15" cy="17" r="7" fill="var(--surface)" fillOpacity="0.85" stroke="currentColor" strokeWidth="2" />
          {/* The same writing, larger, seen through the lens. */}
          <path d="M11 15h8M11 19.5h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M20 22l5.5 5.5" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" />
        </g>
        <g className="qs-think-pencil" style={{ transformOrigin: '13px 30px' }}>
          <path d="M13 30l2-5.5L27 12.5l3.5 3.5L18.5 28z" fill="var(--surface)" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
          <path d="M24 15.5l3.5 3.5" stroke="currentColor" strokeWidth="1.5" />
        </g>
      </svg>
      <p className="min-w-0 text-ui font-medium" aria-hidden="true">
        <span className="qs-think-text">{SOLVE_STEPS[now.step].slice(0, now.letters)}</span>
        <span className="qs-caret ml-0.5 align-[-0.15em]" />
      </p>
    </div>
  )
}
