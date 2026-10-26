'use client'

import { useEffect, useRef } from 'react'
import { buttonClass } from '@/components/ui/primitives'

/**
 * Asks the teacher to confirm before their video explanation goes out: live for students at once when they are
 * trusted, otherwise to a reviewer. Opens by itself when an upload has finished, and from the Publish button.
 */
export function ConfirmVideoDialog({
  open,
  trusted,
  copies,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean
  trusted: boolean
  /** How many copies of the question the video would show on. */
  copies: number
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  const where = `${copies} ${copies === 1 ? 'copy' : 'copies'} of this question`

  return (
    <dialog
      ref={dialog}
      aria-labelledby="confirm-video-title"
      // Esc closes the dialog itself; keep the page's own state in step.
      onClose={onCancel}
      className="m-auto w-[min(440px,calc(100vw-2rem))] rounded-card border border-rule bg-surface p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="px-5 py-5">
        <h2 id="confirm-video-title" className="text-card font-medium">
          {trusted ? 'Make this video live?' : 'Send this video for review?'}
        </h2>
        <p className="mt-2 text-ui text-ink-muted">
          {trusted
            ? `Students will see it straight away on ${where}.`
            : `A reviewer publishes it or sends it back with a note. Once approved it shows on ${where}.`}
        </p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className={buttonClass('outline', 'md')}>
            Not yet
          </button>
          <button type="button" onClick={onConfirm} disabled={busy} className={buttonClass('primary', 'md')}>
            {busy ? 'Saving…' : trusted ? 'Make it live' : 'Send for review'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
