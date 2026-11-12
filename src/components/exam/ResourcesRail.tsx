'use client'

import { useEffect, useState } from 'react'
import type { ResourceItem } from '@/lib/resources'

/** An open book: the rail's one icon. */
function BookIcon({ className = 'size-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M12 6.5C10.3 5.2 7.9 4.5 4.5 4.5c-.6 0-1 .4-1 1v12c0 .6.4 1 1 1 3.4 0 5.8.7 7.5 2 1.7-1.3 4.1-2 7.5-2 .6 0 1-.4 1-1v-12c0-.6-.4-1-1-1-3.4 0-5.8.7-7.5 2Z" />
      <path d="M12 6.5v14" />
    </svg>
  )
}

function PdfMark() {
  return (
    <span className="mt-0.5 inline-flex h-5 shrink-0 items-center rounded-[2px] bg-[#d93025] px-1 text-[0.625rem] font-bold tracking-wide text-white">
      PDF
    </span>
  )
}

function List({ items, onOpen }: { items: ResourceItem[]; onOpen: (item: ResourceItem) => void }) {
  if (!items.length) return <p className="px-4 py-3 text-sm text-ink-muted">No resources for this paper yet.</p>
  return (
    <ul className="divide-y divide-rule">
      {items.map((item) => (
        <li key={item.id}>
          <button type="button" onClick={() => onOpen(item)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2">
            {item.inline ? <PdfMark /> : <span className="mt-0.5 text-xs font-medium text-ink-muted">Link</span>}
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-ink">{item.title}</span>
              {item.exam ? <span className="block text-xs text-ink-muted">For {item.exam}</span> : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/**
 * The practice screen's left rail, under its navbar: one icon that opens the paper's study resources (Admin >
 * Resources) in a panel beside it, and a PDF from it in a viewer over the question. Tablets and computers; phones use
 * ResourcesButton in the bottom bar.
 */
export function ResourcesRail({ items, subject }: { items: ResourceItem[]; subject: string }) {
  const [open, setOpen] = useState(false)
  const [viewing, setViewing] = useState<ResourceItem | null>(null)

  useEffect(() => {
    if (!open && !viewing) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (viewing) setViewing(null)
      else setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, viewing])

  function openItem(item: ResourceItem) {
    if (!item.inline) {
      window.open(item.href, '_blank', 'noopener,noreferrer')
      return
    }
    setViewing(item)
    setOpen(false)
  }

  return (
    <div className="relative hidden w-12 shrink-0 flex-col items-center border-r border-rule bg-surface py-3 md:flex">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label="Resources"
        title="Resources"
        className={`relative flex size-9 items-center justify-center rounded-[3px] ${open || viewing ? 'bg-accent text-white' : 'text-ink-muted hover:bg-surface-2 hover:text-ink'}`}
      >
        <BookIcon />
        {items.length ? (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#d93025] px-1 text-[0.625rem] font-bold text-white">
            {items.length}
          </span>
        ) : null}
      </button>

      {open ? (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
          <div className="absolute inset-y-0 left-full z-40 flex w-80 flex-col border-r border-rule bg-surface shadow-lg" role="dialog" aria-label="Resources">
            <div className="flex items-center justify-between border-b border-rule px-4 py-3">
              <div>
                <p className="text-sm font-medium text-ink">Resources</p>
                <p className="text-xs text-ink-muted">{subject}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="text-sm text-ink-muted hover:text-ink" aria-label="Close">
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <List items={items} onOpen={openItem} />
            </div>
          </div>
        </>
      ) : null}

      {viewing ? (
        <div className="absolute inset-y-0 left-full z-40 flex w-[min(60rem,calc(100vw-3rem))] flex-col border-r border-rule bg-surface shadow-lg" role="dialog" aria-label={viewing.title}>
          <div className="flex items-center gap-3 border-b border-rule px-4 py-2">
            <button type="button" onClick={() => (setViewing(null), setOpen(true))} className="text-sm text-ink-muted hover:text-ink">
              ← All resources
            </button>
            <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{viewing.title}</p>
            <a href={viewing.href} target="_blank" rel="noreferrer" className="text-sm text-accent hover:underline">
              Open in new tab
            </a>
            <button type="button" onClick={() => setViewing(null)} className="text-sm text-ink-muted hover:text-ink" aria-label="Close">
              ✕
            </button>
          </div>
          <iframe src={viewing.href} title={viewing.title} className="min-h-0 w-full flex-1 bg-surface-2" />
        </div>
      ) : null}
    </div>
  )
}

/** Phones: the resources as a button in the bottom bar, opening a sheet; a PDF opens in the phone's own viewer. */
export function ResourcesButton({ items, subject }: { items: ResourceItem[]; subject: string }) {
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Resources"
        className="flex size-9 items-center justify-center rounded-[3px] border border-rule text-ink md:hidden"
      >
        <BookIcon className="size-[1.125rem]" />
      </button>
      {open ? (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-ink/30 md:hidden" onClick={() => setOpen(false)}>
          <div className="max-h-[75dvh] overflow-y-auto rounded-t-[6px] bg-surface pb-[env(safe-area-inset-bottom,0px)]" onClick={(event) => event.stopPropagation()} role="dialog" aria-label="Resources">
            <div className="flex items-center justify-between border-b border-rule px-4 py-3">
              <div>
                <p className="text-sm font-medium text-ink">Resources</p>
                <p className="text-xs text-ink-muted">{subject}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="text-sm text-ink-muted" aria-label="Close">
                ✕
              </button>
            </div>
            <List
              items={items}
              onOpen={(item) => {
                window.open(item.href, '_blank', 'noopener,noreferrer')
                setOpen(false)
              }}
            />
          </div>
        </div>
      ) : null}
    </>
  )
}
