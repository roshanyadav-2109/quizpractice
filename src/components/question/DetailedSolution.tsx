'use client'

import { Fragment, useEffect, useState } from 'react'
import type { SolutionDetail } from '@/lib/guided-help/types'

const asked = new Map<string, Promise<SolutionDetail | null>>()

function loadDetail(questionId: string): Promise<SolutionDetail | null> {
  let request = asked.get(questionId)
  if (!request) {
    request = fetch(`/api/guide/${questionId}?detail=1`)
      .then((r) => (r.ok ? (r.json() as Promise<{ detail: SolutionDetail | null }>) : Promise.reject(new Error(String(r.status)))))
      .then((body) => body.detail)
      .catch(() => {
        setTimeout(() => asked.delete(questionId), 30_000)
        return null
      })
    asked.set(questionId, request)
  }
  return request
}

/** A piece of code without the indentation it had in the whole program. */
function dedent(code: string): string {
  const lines = code.split('\n')
  const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length))
  return lines.map((l) => l.slice(Number.isFinite(pad) ? pad : 0)).join('\n')
}

/** `code` in backticks becomes code; nothing else in the text is read as markup. */
function Text({ children }: { children: string }) {
  return (
    <>
      {children.split('`').map((part, i) =>
        i % 2 ? (
          <code key={i} className="rounded-[3px] bg-surface-2 px-1 text-[0.9em]">
            {part}
          </code>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  )
}

/**
 * The long explanation under a solution's code, for a question that has one: the ideas behind the code, the code piece
 * by piece with what each piece does, and the usual mistakes. Asked for when the Solution tab opens; shows nothing when
 * the question has none.
 */
export function DetailedSolution({ questionId }: { questionId: string }) {
  const [detail, setDetail] = useState<SolutionDetail | null>(null)
  useEffect(() => {
    let live = true
    loadDetail(questionId).then((d) => live && setDetail(d))
    return () => {
      live = false
    }
  }, [questionId])
  if (!detail) return null

  return (
    <div className="mt-10 flex flex-col gap-10">
      {detail.concepts.length ? (
        <section>
          <h3 className="text-card font-medium text-ink">The ideas behind it</h3>
          <div className="mt-4 flex flex-col gap-6">
            {detail.concepts.map((c) => (
              <div key={c.title}>
                <p className="text-body font-medium text-ink">{c.title}</p>
                <p className="mt-1 text-body text-ink-muted"><Text>{c.text}</Text></p>
                {c.example ? <pre className="mt-2 overflow-x-auto rounded-card bg-surface-2 px-4 py-3 font-mono text-meta whitespace-pre-wrap text-ink">{c.example}</pre> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <h3 className="text-card font-medium text-ink">The code, piece by piece</h3>
        <ol className="mt-4 flex flex-col gap-6">
          {detail.lines.map((l, i) => (
            <li key={i}>
              <pre className="overflow-x-auto rounded-card bg-surface-2 px-4 py-3 font-mono text-meta whitespace-pre-wrap text-ink">{dedent(l.code)}</pre>
              <p className="mt-2 flex gap-3 text-body text-ink">
                <span className="mt-0.5 shrink-0 text-ui tabular-nums text-accent">{i + 1}</span>
                <span><Text>{l.say}</Text></span>
              </p>
            </li>
          ))}
        </ol>
      </section>

      {detail.mistakes.length ? (
        <section>
          <h3 className="text-card font-medium text-ink">Mistakes to avoid</h3>
          <ul className="mt-3 flex flex-col gap-2.5">
            {detail.mistakes.map((m, i) => (
              <li key={i} className="text-body text-ink-muted"><Text>{m}</Text></li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
