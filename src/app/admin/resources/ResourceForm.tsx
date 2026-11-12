'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { deleteResource } from './actions'

export interface Branch {
  id: string
  name: string
  levels: { id: string; name: string; subjects: { id: string; name: string }[] }[]
}

const FIELD = 'h-9 rounded-[3px] border border-rule bg-surface px-2 text-xs text-ink'

/** Attach a PDF (or a link) to a subject, for one exam or for every exam of the subject. */
export function ResourceForm({ branches, exams }: { branches: Branch[]; exams: { id: string; name: string }[] }) {
  const router = useRouter()
  const form = useRef<HTMLFormElement>(null)
  const [program, setProgram] = useState('')
  const [level, setLevel] = useState('')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const levels = branches.find((branch) => branch.id === program)?.levels ?? []
  const subjects = levels.find((entry) => entry.id === level)?.subjects ?? []

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch('/api/admin/resources', { method: 'POST', body: new FormData(event.currentTarget) })
      const result = (await response.json().catch(() => ({ ok: false, error: `Upload failed (${response.status}).` }))) as {
        ok: boolean
        error?: string
      }
      if (result.ok) {
        setMessage({ ok: true, text: 'Added. Students see it in the practice screen now.' })
        const fields = form.current
        if (fields) {
          for (const name of ['title', 'url', 'file']) {
            const input = fields.elements.namedItem(name)
            if (input instanceof HTMLInputElement) input.value = ''
          }
        }
        router.refresh()
      } else {
        setMessage({ ok: false, text: result.error ?? 'Could not add it.' })
      }
    } catch {
      setMessage({ ok: false, text: 'Upload failed. Check the connection and try again.' })
    } finally {
      setPending(false)
    }
  }

  return (
    <form ref={form} onSubmit={submit} className="flex flex-wrap items-end gap-2 rounded-[3px] border border-rule p-3">
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        Branch
        <select
          className={FIELD}
          value={program}
          required
          onChange={(event) => {
            setProgram(event.target.value)
            setLevel('')
          }}
        >
          <option value="">Choose</option>
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        Level
        <select className={FIELD} value={level} onChange={(event) => setLevel(event.target.value)} disabled={!program} required>
          <option value="">Choose</option>
          {levels.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        Subject
        <select key={level} name="subject" className={FIELD} disabled={!level} required defaultValue="">
          <option value="">Choose</option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        For
        <select name="exam" className={FIELD} defaultValue="">
          <option value="">Every exam (and week-wise)</option>
          {exams.map((exam) => (
            <option key={exam.id} value={exam.id}>
              {exam.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs text-ink-muted">
        Title
        <input name="title" required maxLength={200} placeholder="Week 1 to 4 notes" className={FIELD} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        PDF (up to 40 MB)
        <input
          name="file"
          type="file"
          accept="application/pdf,.pdf"
          className="text-xs text-ink file:mr-2 file:h-9 file:rounded-[3px] file:border file:border-rule file:bg-surface-2 file:px-3 file:text-xs"
        />
      </label>
      <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs text-ink-muted">
        or a link
        <input name="url" type="url" placeholder="https://drive.google.com/..." className={FIELD} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        Link type
        <select name="kind" className={FIELD} defaultValue="">
          <option value="">From the address</option>
          <option value="pdf">PDF (e.g. a PDF on Drive)</option>
          <option value="sheet">Sheet</option>
          <option value="colab">Colab</option>
          <option value="drive">Drive</option>
          <option value="file">Other file</option>
        </select>
      </label>
      <button type="submit" disabled={pending} className="h-9 rounded-[3px] bg-ink px-4 text-xs font-medium text-surface disabled:opacity-60">
        {pending ? 'Uploading…' : 'Add resource'}
      </button>
      {message ? <p className={`w-full text-xs ${message.ok ? 'text-correct' : 'text-incorrect'}`}>{message.text}</p> : null}
    </form>
  )
}

export function RemoveResource({ id }: { id: string }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await deleteResource(id)
            setError(result.error ?? null)
          })
        }
        className="text-incorrect hover:underline disabled:opacity-60"
      >
        {pending ? 'Removing…' : 'Remove'}
      </button>
      {error ? <span className="ml-2 text-incorrect">{error}</span> : null}
    </span>
  )
}
