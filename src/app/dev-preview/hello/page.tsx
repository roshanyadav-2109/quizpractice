'use client'
// LOCAL PREVIEW ONLY (never committed): the music panel's first-open greeting, replayable.
import { useState } from 'react'
import { MusicHello } from '@/components/music/MusicHello'
import '@/components/music/music.css'

export default function HelloPreview() {
  const [run, setRun] = useState(1)
  const [shown, setShown] = useState(true)
  return (
    <div className="flex min-h-screen items-start justify-end gap-6 bg-surface-2 p-6">
      <button type="button" onClick={() => { setShown(true); setRun((n) => n + 1) }} className="rounded-control border border-rule bg-surface px-4 py-2 text-ui">
        Play again
      </button>
      <div className="qm relative h-[640px] w-[24rem] overflow-hidden rounded-card border border-rule bg-surface">
        <p className="p-6 text-ui text-ink-muted">(the music panel sits under the greeting)</p>
        {shown ? <MusicHello key={run} onDone={() => setShown(false)} /> : null}
      </div>
    </div>
  )
}
