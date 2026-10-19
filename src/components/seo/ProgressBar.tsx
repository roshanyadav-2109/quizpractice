'use client'

import { useViewer } from '@/components/site/Viewer'

const BLOCKS = 10

/**
 * "NN% done" as ten small blocks, light at the start and darker towards the end, for a signed-in student who has started a
 * paper in learning mode. Nothing for anyone else: the page around it is the same for every visitor and this is filled in
 * only here, in the browser.
 */
export function ProgressBar({ setId, className = '' }: { setId: string; className?: string }) {
  const progress = useViewer().progress[setId]
  if (!progress || progress.total <= 0) return null
  const percent = Math.min(100, Math.round((progress.answered / progress.total) * 100))
  const filled = (percent / 100) * BLOCKS
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span
        role="progressbar"
        aria-label="Answered in learning mode"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="flex min-w-0 flex-1 gap-[3px]"
      >
        {Array.from({ length: BLOCKS }, (_, i) => {
          // How much of this block is filled: all of it, part of it (the block in progress), or none.
          const share = Math.max(0, Math.min(1, filled - i))
          return (
            <span key={i} className="h-2 min-w-0 flex-1 overflow-hidden rounded-[2px] bg-surface-3">
              {share > 0 ? (
                <span
                  className="block h-full bg-correct"
                  style={{ width: `${share * 100}%`, opacity: 0.3 + 0.7 * (i / (BLOCKS - 1)) }}
                />
              ) : null}
            </span>
          )
        })}
      </span>
      <span className="shrink-0 text-meta text-ink-muted tabular-nums">{percent}% done</span>
    </div>
  )
}
