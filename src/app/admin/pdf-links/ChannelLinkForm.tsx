'use client'

import { useActionState, useState, useTransition } from 'react'
import { deleteChannelLink, saveChannelLink } from './actions'
import type { ActionState } from '@/app/admin/actions'

export interface Branch {
  id: string
  name: string
  levels: { id: string; name: string; subjects: { id: string; name: string }[] }[]
}

const NETWORKS = [
  { value: 'telegram', label: 'Telegram' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'youtube', label: 'YouTube' },
]

const FIELD = 'h-9 rounded-[3px] border border-rule bg-surface px-2 text-xs text-ink'

/**
 * Set a channel's link for a place. Choose only as far down as the link should reach: a branch alone covers all its
 * levels and subjects, a branch and level all that level's subjects, a subject only itself.
 */
export function ChannelLinkForm({ branches }: { branches: Branch[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveChannelLink, {})
  const [program, setProgram] = useState('')
  const [level, setLevel] = useState('')
  const levels = branches.find((branch) => branch.id === program)?.levels ?? []
  const subjects = levels.find((entry) => entry.id === level)?.subjects ?? []

  return (
    <form action={action} className="flex flex-wrap items-end gap-2 rounded-[3px] border border-rule p-3">
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        Channel
        <select name="network" className={FIELD} defaultValue="telegram">
          {NETWORKS.map((network) => (
            <option key={network.value} value={network.value}>
              {network.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        Branch
        <select
          name="program"
          className={FIELD}
          value={program}
          onChange={(event) => {
            setProgram(event.target.value)
            setLevel('')
          }}
        >
          <option value="">Every branch</option>
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        Level
        <select name="level" className={FIELD} value={level} onChange={(event) => setLevel(event.target.value)} disabled={!program}>
          <option value="">Every level</option>
          {levels.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        Subject
        <select name="subject" className={FIELD} disabled={!level} key={level}>
          <option value="">Every subject</option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-[16rem] flex-1 flex-col gap-1 text-xs text-ink-muted">
        Link
        <input name="url" type="url" required placeholder="https://t.me/..." className={FIELD} />
      </label>
      <button type="submit" disabled={pending} className="h-9 rounded-[3px] bg-ink px-4 text-xs font-medium text-surface disabled:opacity-60">
        {pending ? 'Saving…' : 'Save link'}
      </button>
      {state.error ? <p className="w-full text-xs text-incorrect">{state.error}</p> : null}
      {state.ok ? <p className="w-full text-xs text-correct">Saved. PDFs made from now on use it.</p> : null}
    </form>
  )
}

export function RemoveLink({ id }: { id: number }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await deleteChannelLink(id)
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
