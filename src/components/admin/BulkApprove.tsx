'use client'

import { useEffect, useState, useTransition } from 'react'
import { approveSolutions } from '@/app/admin/actions'

/** The id that ties the review list's tick boxes (rendered on the server, `form={BULK_FORM}`) to this bar. */
export const BULK_FORM = 'bulk-approve'

function boxes(): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][form="${BULK_FORM}"]`)]
}

/**
 * Approve several explanations in one go: tick them in the list, then Approve. "Select all" ticks this page, "Select
 * videos" only the ones with a video.
 */
export function BulkApprove() {
  const [count, setCount] = useState(0)
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    const recount = () => setCount(boxes().filter((box) => box.checked).length)
    recount()
    document.addEventListener('change', recount)
    return () => document.removeEventListener('change', recount)
  }, [])

  function pick(which: 'all' | 'videos' | 'none') {
    for (const box of boxes()) box.checked = which === 'all' || (which === 'videos' && box.dataset.video === 'true')
    setCount(boxes().filter((box) => box.checked).length)
  }

  function approve() {
    const ids = boxes()
      .filter((box) => box.checked)
      .map((box) => box.value)
    if (ids.length === 0) return
    if (!window.confirm(`Approve ${ids.length} explanation${ids.length === 1 ? '' : 's'}? Each goes live on every copy of its question.`)) return
    setMessage(null)
    startTransition(async () => {
      const result = await approveSolutions(ids)
      if (result.error) {
        setMessage({ tone: 'error', text: result.error })
        return
      }
      const approved = result.approved ?? 0
      const skipped = ids.length - approved
      setMessage({
        tone: 'ok',
        text: `Approved ${approved}.${skipped > 0 ? ` ${skipped} had already been decided or are not waiting for review.` : ''}`,
      })
      pick('none')
    })
  }

  const link = 'text-accent hover:underline disabled:opacity-60'
  return (
    <form id={BULK_FORM} onSubmit={(event) => event.preventDefault()} className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
      <button type="button" onClick={() => pick('all')} disabled={pending} className={link}>
        Select all
      </button>
      <button type="button" onClick={() => pick('videos')} disabled={pending} className={link}>
        Select videos
      </button>
      {count > 0 ? (
        <button type="button" onClick={() => pick('none')} disabled={pending} className={link}>
          Clear
        </button>
      ) : null}
      <button
        type="button"
        onClick={approve}
        disabled={pending || count === 0}
        className="ml-auto inline-flex h-6 items-center rounded-[3px] bg-correct px-2 text-[0.75rem] text-on-solid transition-colors hover:opacity-90 disabled:opacity-60"
      >
        {pending ? 'Approving…' : `Approve ${count > 0 ? count : ''} selected`.replace('  ', ' ')}
      </button>
      {message ? (
        <p className={`w-full ${message.tone === 'error' ? 'text-incorrect' : 'text-correct'}`} aria-live="polite">
          {message.text}
        </p>
      ) : null}
    </form>
  )
}
