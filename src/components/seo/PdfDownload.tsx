'use client'

import { useEffect, useState } from 'react'
import { useSignIn } from '@/components/site/AuthDialog'
import { useViewer } from '@/components/site/Viewer'
import { DownloadSimple } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'

/** Whether downloads are on (Admin > PDF downloads): asked once per page, however many icons it has. */
let enabled: Promise<boolean> | null = null
function pdfEnabled(): Promise<boolean> {
  enabled ??= fetch('/api/pdf-enabled', { credentials: 'same-origin' })
    .then((response) => (response.ok ? response.json() : { on: false }))
    .then((body: { on?: boolean }) => body.on === true)
    .catch(() => false)
  return enabled
}

/** The PDF file icon: a red page with a folded corner and "PDF" on it, as Google Drive draws it. */
export function PdfIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 2h8.5L20 7.5V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="#ea4335" />
      <path d="M14.5 2v4a1.5 1.5 0 0 0 1.5 1.5h4z" fill="#f8b3ac" />
      <text x="12" y="17.2" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="6.2" fontWeight="700" fill="#fff">
        PDF
      </text>
    </svg>
  )
}

/**
 * "Download PDF" for a PYQ paper: the paper with its answer key, from /api/pdf/<set>. Signed out, it opens the
 * sign-in first. The PDF is fetched rather than linked, so a refusal (the daily limit) is said here in words instead
 * of a browser error page, and the button can say it is working while the PDF is made.
 *
 * `icon`: the PDF icon alone, beside the share button on a paper's card and on its page; a refusal shows in a small
 * note under it.
 */
export function PdfDownload({ setId, className = '', variant = 'button' }: { setId: string; className?: string; variant?: 'button' | 'icon' }) {
  const { status } = useViewer()
  // Hidden until the site says downloads are on, so turning them off in admin hides every icon at once.
  const [on, setOn] = useState(false)
  useEffect(() => {
    let live = true
    void pdfEnabled().then((value) => live && setOn(value))
    return () => {
      live = false
    }
  }, [])
  const { openSignIn } = useSignIn()
  // What the button is doing: making the PDF on the server, then bringing it down (with how far it has got).
  const [stage, setStage] = useState<null | 'preparing' | number>(null)
  const busy = stage !== null
  const [problem, setProblem] = useState<string | null>(null)

  async function download() {
    if (status !== 'signed-in') {
      openSignIn(window.location.pathname)
      return
    }
    setStage('preparing')
    setProblem(null)
    // A connection that stops moving is given up on after this long, rather than left to hang for minutes.
    const STALL_MS = 30_000
    const controller = new AbortController()
    let stalled = false
    let watchdog = window.setTimeout(() => ((stalled = true), controller.abort()), 90_000)
    const moved = () => {
      window.clearTimeout(watchdog)
      watchdog = window.setTimeout(() => ((stalled = true), controller.abort()), STALL_MS)
    }
    try {
      const response = await fetch(`/api/pdf/${setId}`, { credentials: 'same-origin', signal: controller.signal })
      if (response.status === 401) {
        openSignIn(window.location.pathname)
        return
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null
        setProblem(body?.message ?? 'The PDF could not be made just now. Try again in a minute.')
        return
      }
      const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'Quiz-Space-PYQ.pdf'
      const total = Number(response.headers.get('Content-Length')) || 0
      moved()
      setStage(0)
      // Read it piece by piece, so the button can say how far it has got and a stalled connection is noticed.
      const chunks: Uint8Array<ArrayBuffer>[] = []
      let received = 0
      const reader = response.body?.getReader()
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          chunks.push(value)
          received += value.length
          moved()
          if (total) setStage(Math.min(99, Math.round((received / total) * 100)))
        }
      } else {
        chunks.push(new Uint8Array(await response.arrayBuffer()))
      }
      const url = URL.createObjectURL(new Blob(chunks, { type: 'application/pdf' }))
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      setProblem(
        stalled
          ? 'The download stalled on the way. Try again: the PDF is ready now, so it will be quick.'
          : 'The PDF could not be downloaded. Check your connection and try again.',
      )
    } finally {
      window.clearTimeout(watchdog)
      setStage(null)
    }
  }

  if (!on) return null

  const doing = stage === 'preparing' ? 'Preparing the PDF…' : typeof stage === 'number' ? `Downloading ${stage}%…` : null

  if (variant === 'icon') {
    return (
      <span className={`relative inline-flex ${className}`}>
        <button
          type="button"
          onClick={download}
          disabled={busy}
          aria-label="Download PDF with answers"
          title={doing ?? 'Download PDF with answers'}
          className={`flex h-8 w-8 shrink-0 items-center justify-center transition-transform hover:scale-110 disabled:cursor-wait ${busy ? 'animate-pulse' : ''}`}
        >
          <PdfIcon size={24} />
        </button>
        {doing ? (
          <span role="status" className="absolute top-full right-0 z-20 mt-1 rounded-control border border-rule bg-surface px-2 py-1 text-meta whitespace-nowrap text-ink-muted shadow-lg">
            {doing}
          </span>
        ) : null}
        {problem ? (
          <span role="alert" className="absolute top-full right-0 z-20 mt-1 w-64 rounded-control border border-rule bg-surface p-2 text-meta text-incorrect shadow-lg">
            {problem}
          </span>
        ) : null}
      </span>
    )
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={download}
        disabled={busy}
        className={buttonClass('outline', 'lg', 'w-full justify-center disabled:opacity-70')}
      >
        <DownloadSimple size={18} aria-hidden="true" />
        {doing ?? 'Download PDF with answers'}
      </button>
      {problem ? (
        <p role="alert" className="mt-2 text-meta text-incorrect">
          {problem}
        </p>
      ) : null}
    </div>
  )
}
