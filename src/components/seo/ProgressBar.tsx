'use client'

import { useViewer } from '@/components/site/Viewer'

/**
 * "NN% done" as a thin bar under a paper's card, for a signed-in student who has started it in learning mode. Nothing for
 * anyone else: the page around it is the same for every visitor and this is filled in only here, in the browser.
 */
export function ProgressBar({ setId, className = '' }: { setId: string; className?: string }) {
  const progress = useViewer().progress[setId]
  if (!progress || progress.total <= 0) return null
  const percent = Math.min(100, Math.round((progress.answered / progress.total) * 100))
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span
        role="progressbar"
        aria-label="Answered in learning mode"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-3"
      >
        <span className="block h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
      </span>
      <span className="shrink-0 text-meta text-ink-muted tabular-nums">{percent}% done</span>
    </div>
  )
}
