'use client'

import dynamic from 'next/dynamic'
import { useEffect, useLayoutEffect } from 'react'
import { buttonClass } from '@/components/ui/primitives'
import { Scribble, X } from '@/components/ui/icons'

/** The teaching whiteboard, loaded only when a student first opens rough work. */
const Whiteboard = dynamic(() => import('@/components/board/Whiteboard').then((m) => m.Whiteboard), {
  ssr: false,
  loading: () => <p className="m-auto text-ui text-ink-muted">Opening the board…</p>,
})

/** Rough work is kept for 5 hours after it was last changed, then cleared. */
const KEEP_MS = 5 * 60 * 60 * 1000
/** Where the board keeps rough work (Whiteboard's storage prefix plus ours). */
const ROUGH_PREFIX = 'qp-board:rough:'

/** Deletes every rough-work board in this browser last changed more than 5 hours ago. */
function clearOldRoughWork() {
  try {
    const now = Date.now()
    const stale: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (!key?.startsWith(ROUGH_PREFIX)) continue
      let saved = 0
      try {
        saved = Number((JSON.parse(window.localStorage.getItem(key) ?? '{}') as { t?: unknown }).t) || 0
      } catch {
        // Unreadable: treat as old.
      }
      if (now - saved > KEEP_MS) stale.push(key)
    }
    for (const key of stale) window.localStorage.removeItem(key)
  } catch {
    // Storage blocked: nothing is kept anyway.
  }
}

/** Opens and closes the rough-work board beside the question. */
export function RoughWorkButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  // Old rough work goes as soon as a paper opens, not only when the board does.
  useEffect(clearOldRoughWork, [])
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={open}
      // Not on a phone: too little room to write beside the question.
      className={buttonClass('outline', 'md', `max-md:hidden ${open ? '!border-ink !bg-ink !text-surface' : ''}`)}
    >
      <Scribble size={16} aria-hidden="true" />
      <span>Rough work</span>
    </button>
  )
}

/**
 * A board for rough work, shown beside the question (below it on a tablet) so
 * the question stays in view: pen, highlighter, eraser, shapes, pages and undo.
 * One board for the whole paper, the same on every question, with more pages
 * when one fills up. It is kept in this browser for 5 hours after it was last
 * changed, then cleared. Nothing is uploaded or marked.
 */
export function RoughWorkPanel({ storageKey, onClose }: { storageKey: string; onClose: () => void }) {
  // Before the board below restores the paper's work (layout effects run before its effect).
  useLayoutEffect(clearOldRoughWork, [storageKey])
  return (
    <section
      aria-labelledby="rough-title"
      className="flex h-[52%] min-h-0 shrink-0 select-none flex-col max-md:hidden border-t border-rule bg-surface-2 lg:h-auto lg:w-[52%] lg:border-t-0 lg:border-l"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 px-3 pt-2">
        <h2 id="rough-title" className="text-meta font-medium text-ink-muted">
          Rough work
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close rough work"
          className="flex h-8 w-8 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink"
        >
          <X size={16} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        <Whiteboard storageKey={storageKey} layout="fill" className="h-full w-full" />
      </div>
    </section>
  )
}
