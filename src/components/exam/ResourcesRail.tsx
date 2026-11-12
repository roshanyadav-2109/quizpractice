'use client'

import { useEffect, useState } from 'react'
import type { ResourceItem } from '@/lib/resources'

/**
 * The rail's one icon, drawn for Quiz Space: two notes sheets, one behind the other, the front one with ruled lines and
 * a red bookmark ribbon. Filled, in the current colour, with the ribbon always red.
 */
function BookIcon({ className = 'size-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="7" y="2" width="13" height="16.5" rx="2" fill="currentColor" opacity="0.35" />
      <rect x="4" y="5" width="13" height="17" rx="2" fill="currentColor" />
      <path d="M7 11.2h7M7 14.2h7M7 17.2h4.5" stroke="var(--surface, #fff)" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M11.5 5v4.6l1.6-1.2 1.6 1.2V5Z" fill="#d93025" />
    </svg>
  )
}

/** The icon of a resource's kind: a PDF, a Google Sheet, a Colab notebook, something on Drive, or "FILE" for any other link. */
function KindIcon({ kind }: { kind: ResourceItem['kind'] }) {
  const box = 'mt-0.5 flex size-6 shrink-0 items-center justify-center'
  if (kind === 'pdf')
    return (
      <span className={box} aria-label="PDF">
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
          <path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="#d93025" />
          <path d="M14 2v5h5" fill="#f28b82" />
          <text x="12" y="17.5" textAnchor="middle" fontSize="6.2" fontWeight="700" fill="#fff" fontFamily="sans-serif">PDF</text>
        </svg>
      </span>
    )
  if (kind === 'sheet')
    return (
      <span className={box} aria-label="Sheet">
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
          <path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="#0f9d58" />
          <path d="M14 2v5h5" fill="#87ceac" />
          <path d="M7.5 11h9v7h-9z M7.5 13.3h9 M7.5 15.7h9 M11 11v7" fill="none" stroke="#fff" strokeWidth="1.1" />
        </svg>
      </span>
    )
  if (kind === 'colab')
    return (
      <span className={box} aria-label="Colab">
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
          <path d="M9.5 7.2a4.8 4.8 0 1 0 0 9.6l1.4-2.3a2.4 2.4 0 1 1 0-5Z" fill="#f9ab00" />
          <path d="M14.5 7.2a4.8 4.8 0 1 1 0 9.6l-1.4-2.3a2.4 2.4 0 1 0 0-5Z" fill="#e8710a" />
        </svg>
      </span>
    )
  if (kind === 'drive')
    return (
      <span className={box} aria-label="Drive">
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
          <path d="M8.2 3.5h7.6l6 10.4h-7.6Z" fill="#ffba00" />
          <path d="M8.2 3.5 2.2 13.9l3.8 6.6 6-10.4Z" fill="#0f9d58" />
          <path d="M6 20.5h12l3.8-6.6H9.8Z" fill="#4285f4" />
        </svg>
      </span>
    )
  return (
    <span className="mt-0.5 inline-flex h-6 shrink-0 items-center rounded-[3px] border border-rule bg-surface-2 px-1.5 text-[0.625rem] font-bold tracking-wide text-ink-muted">
      FILE
    </span>
  )
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="size-[1.125rem]" aria-hidden>
      <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14" />
    </svg>
  )
}

function List({ items, onOpen }: { items: ResourceItem[]; onOpen: (item: ResourceItem) => void }) {
  if (!items.length) return <p className="px-4 py-3 text-sm text-ink-muted">No resources for this paper yet.</p>
  return (
    <ul className="divide-y divide-rule">
      {items.map((item) => (
        <li key={item.id} className="flex items-stretch hover:bg-surface-2">
          <button type="button" onClick={() => onOpen(item)} className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 text-left">
            <KindIcon kind={item.kind} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm break-words text-ink">{item.title}</span>
              {item.exam ? <span className="block text-xs text-ink-muted">For {item.exam}</span> : null}
            </span>
          </button>
          {item.download ? (
            <a
              href={item.download}
              download
              target="_blank"
              rel="noreferrer"
              aria-label={`Download ${item.title}`}
              title="Download"
              className="flex w-11 shrink-0 items-center justify-center text-ink-muted hover:text-ink"
            >
              <DownloadIcon />
            </a>
          ) : (
            <span className="w-4 shrink-0" />
          )}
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

  // A paper with no material has no rail at all.
  if (!items.length) return null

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
        className={`relative flex size-9 items-center justify-center rounded-[3px] ${open || viewing ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:bg-surface-2 hover:text-ink'}`}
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
