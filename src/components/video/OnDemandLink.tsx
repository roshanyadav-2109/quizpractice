'use client'

import { useState } from 'react'
import { ArrowUpRight } from '@/components/ui/icons'
import { fetchVideo } from '@/lib/video-client'

/**
 * A student's explanation video that is not on YouTube (Vimeo, another site): its link is asked for only when the
 * student presses the button (/api/video), then opened in a new tab.
 */
export function OnDemandLink({ questionId, solutionId }: { questionId: string; solutionId: string }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function open() {
    // The tab is opened at once, while the press still counts, and pointed at the video when its link arrives.
    const tab = window.open('about:blank', '_blank')
    setBusy(true)
    setProblem(null)
    try {
      const result = await fetchVideo(questionId, solutionId)
      const url = result.kind === 'link' ? result.url : `https://youtu.be/${result.video.id}`
      if (tab) tab.location.href = url
      else window.location.href = url
    } catch (failure) {
      tab?.close()
      setProblem(failure instanceof Error ? failure.message : 'The video could not be loaded.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="px-4 pb-4">
      <button type="button" onClick={() => void open()} disabled={busy} className="inline-flex items-center gap-1 text-ui text-accent hover:underline">
        {busy ? 'Opening the video…' : 'Watch the video solution'}
        <ArrowUpRight size={14} aria-hidden="true" />
      </button>
      {problem ? <p className="mt-1 text-meta text-incorrect">{problem}</p> : null}
    </div>
  )
}
