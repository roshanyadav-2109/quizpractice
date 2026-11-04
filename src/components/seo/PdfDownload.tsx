'use client'

import { useState } from 'react'
import { useSignIn } from '@/components/site/AuthDialog'
import { useViewer } from '@/components/site/Viewer'
import { DownloadSimple } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'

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
  const { openSignIn } = useSignIn()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function download() {
    if (status !== 'signed-in') {
      openSignIn(window.location.pathname)
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      const response = await fetch(`/api/pdf/${setId}`, { credentials: 'same-origin' })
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
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      setProblem('The PDF could not be downloaded. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  if (variant === 'icon') {
    return (
      <span className={`relative inline-flex ${className}`}>
        <button
          type="button"
          onClick={download}
          disabled={busy}
          aria-label="Download PDF with answers"
          title={busy ? 'Preparing the PDF…' : 'Download PDF with answers'}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-rule bg-surface transition-colors hover:border-rule-strong hover:bg-surface-2 disabled:cursor-wait ${busy ? 'animate-pulse' : ''}`}
        >
          <PdfIcon size={20} />
        </button>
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
        {busy ? 'Preparing the PDF…' : 'Download PDF with answers'}
      </button>
      {problem ? (
        <p role="alert" className="mt-2 text-meta text-incorrect">
          {problem}
        </p>
      ) : null}
    </div>
  )
}
