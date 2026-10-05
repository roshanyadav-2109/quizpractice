'use client'

import { useState, useTransition } from 'react'
import type { ActionState } from '@/app/admin/actions'

/**
 * Which exam a paper is filed under, e.g. OPPE 1 or OPPE 2 for an OPPE paper. Changing it moves
 * the paper's pages (the exam is part of the address), so it says so when the paper is live.
 */
export function PaperExamForm({
  currentExamTypeId,
  examTypes,
  published,
  action,
}: {
  currentExamTypeId: string
  examTypes: { id: string; name: string }[]
  published: boolean
  /** setPaperExam bound to the paper. */
  action: (examTypeId: string) => Promise<ActionState>
}) {
  const [examTypeId, setExamTypeId] = useState(currentExamTypeId)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function save() {
    const target = examTypes.find((exam) => exam.id === examTypeId)
    if (!target || examTypeId === currentExamTypeId) return
    if (published && !window.confirm(`File this live paper under ${target.name}? Its page addresses change with the exam.`)) return
    setError(null)
    startTransition(async () => {
      const result = await action(examTypeId)
      if (result?.error) setError(result.error)
    })
  }

  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <label className="flex items-center gap-1.5 text-ink-muted">
        Exam
        <select
          value={examTypeId}
          onChange={(event) => setExamTypeId(event.target.value)}
          className="h-7 rounded-[3px] border border-rule bg-surface px-2 text-[0.78125rem] text-ink outline-none focus:border-accent"
        >
          {examTypes.map((exam) => (
            <option key={exam.id} value={exam.id}>
              {exam.name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={save}
        disabled={examTypeId === currentExamTypeId || pending}
        className="inline-flex h-7 items-center rounded-[3px] bg-accent px-2.5 text-[0.78125rem] text-accent-ink hover:bg-accent-hover disabled:opacity-40"
      >
        {pending ? 'Saving…' : 'Save'}
      </button>
      {error ? <span className="w-full text-incorrect">{error}</span> : null}
    </span>
  )
}
