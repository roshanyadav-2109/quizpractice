'use client'

import { useState } from 'react'
import { useSignIn } from '@/components/site/AuthDialog'
import { useViewer } from '@/components/site/Viewer'
import { DownloadSimple } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'

/**
 * "Download PDF" for a PYQ paper: the paper with its answer key, from /api/pdf/<set>. Signed out, it opens the
 * sign-in first. The PDF is fetched rather than linked, so a refusal (the daily limit) is said here in words instead
 * of a browser error page, and the button can say it is working while the PDF is made.
 */
export function PdfDownload({ setId, className = '' }: { setId: string; className?: string }) {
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
