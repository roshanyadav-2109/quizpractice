'use client'

import { useState, useTransition } from 'react'
import { setPdfDownloads } from './actions'

/** On: every PYQ paper shows its PDF icon and downloads work. Off: no icon anywhere, and downloads are refused. */
export function PdfSwitch({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-[3px] border border-rule px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">PDF downloads are {on ? 'on' : 'off'}</p>
        <p className="text-xs text-ink-muted">
          {on
            ? 'Every PYQ paper shows the PDF icon beside its share button.'
            : 'No PDF icon is shown anywhere, and downloads are refused.'}{' '}
          A change reaches every page within about 20 seconds.
        </p>
        {error ? <p className="mt-1 text-xs text-incorrect">{error}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const next = !on
            const result = await setPdfDownloads(next)
            if (result.ok) {
              setOn(next)
              setError(null)
            } else {
              setError(result.error ?? 'Could not change it.')
            }
          })
        }
        className={`h-9 rounded-[3px] px-4 text-xs font-medium disabled:opacity-60 ${
          on ? 'border border-rule bg-surface text-ink hover:bg-surface-2' : 'bg-ink text-surface'
        }`}
      >
        {pending ? 'Saving…' : on ? 'Turn off downloads' : 'Turn on downloads'}
      </button>
    </div>
  )
}
