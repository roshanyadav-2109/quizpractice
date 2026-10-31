'use client'

import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Books, MusicNotes, Pause, X } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'
import { MusicPromoArt } from './MusicPromoArt'

/**
 * The announcement that the practice screens now play music: shown once to a visitor on a public page, a few seconds
 * after they arrive, and never again on that device once they have closed it or followed it.
 *
 *  - Only on the pages people browse (home, papers, subjects, exams, programmes, years). Never on a paper being
 *    attempted, the dashboard, the teacher desk, the admin pages, sign-in or a result: nobody is interrupted mid-paper.
 *  - Closable by the cross, Escape, a press on the dark ground, or "Maybe later". On a phone it rises from the bottom
 *    as a sheet instead of covering the page.
 *  - To look at it while building, open any page with ?promo=1 (development only).
 */

const KEY = 'qs-music-promo'
const DELAY_MS = 3200
const PAGES = ['/', '/papers', '/subjects', '/exam', '/pyq', '/program', '/year']

function onAPublicPage(pathname: string): boolean {
  return PAGES.some((page) => (page === '/' ? pathname === '/' : pathname === page || pathname.startsWith(`${page}/`)))
}

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

const POINTS = [
  { icon: MusicNotes, text: 'Search any song, or play a Bollywood, Punjabi or lo-fi station' },
  { icon: Books, text: 'Every IITM BS paper with answers, in the same place' },
  { icon: Pause, text: 'Off until you press play, never in your way' },
] as const

export function MusicPromo() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const dialog = useRef<HTMLDivElement>(null)
  const returnTo = useRef<Element | null>(null)
  const titleId = useId()
  const bodyId = useId()

  // After a few quiet seconds on a public page, for someone who has not seen it.
  useEffect(() => {
    const forced = process.env.NODE_ENV !== 'production' && new URLSearchParams(window.location.search).has('promo')
    if (!forced && (!onAPublicPage(pathname) || seen())) return
    const timer = window.setTimeout(() => {
      returnTo.current = document.activeElement
      setOpen(true)
    }, forced ? 400 : DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [pathname])

  const close = useCallback(() => {
    setOpen(false)
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      // Blocked storage: it may show again on the next visit, which is acceptable.
    }
    if (returnTo.current instanceof HTMLElement) returnTo.current.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    dialog.current?.focus()
    const scroll = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close()
        return
      }
      if (event.key !== 'Tab' || !dialog.current) return
      // Keep Tab inside the announcement while it is open.
      const focusable = dialog.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.documentElement.style.overflow = scroll
    }
  }, [open, close])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/45 sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        className="qs-promo-in relative flex max-h-[94dvh] w-full max-w-[53rem] flex-col overflow-hidden rounded-t-card border border-rule bg-surface outline-none focus-visible:outline-none sm:flex-row sm:rounded-card"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute top-3 right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-surface/90 text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <X size={18} aria-hidden="true" />
        </button>

        {/* The picture sits above the words on a phone and beside them from a tablet up. */}
        <div className="bg-canvas px-5 pt-6 sm:order-2 sm:flex sm:w-[46%] sm:shrink-0 sm:items-center sm:px-6 sm:py-8 [@media(max-height:480px)]:py-4">
          <MusicPromoArt className="mx-auto h-auto w-full max-w-[14rem] sm:max-w-none" />
        </div>

        <div className="flex flex-1 flex-col justify-center px-6 pt-5 pb-5 sm:order-1 sm:px-10 sm:py-10 [@media(max-height:480px)]:py-5">
          <p className="inline-flex w-fit items-center gap-2 rounded-full bg-accent-soft px-3 py-1 text-micro font-medium text-accent">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
            New on Quiz Space
          </p>
          <h2 id={titleId} className="mt-3 text-[1.625rem] leading-[1.15] font-medium text-balance text-ink sm:text-[2.125rem] [@media(max-height:480px)]:text-[1.625rem]">
            Listen to ad-free music while you study.
          </h2>
          <p id={bodyId} className="mt-2 text-body text-ink-muted sm:hidden">
            Search any song or play a station, and practise your PYQs without leaving the page.
          </p>
          <p className="mt-3 hidden text-body text-ink-muted sm:block">
            Put your earphones in and work through your PYQs with ad-free music playing, without leaving the page. The papers and your
            music, in one place, only on Quiz Space.
          </p>

          <ul className="mt-5 hidden flex-col gap-2.5 sm:flex [@media(max-height:620px)]:hidden">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-ui text-ink">
                <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-surface-2 text-ink">
                  <Icon size={17} />
                </span>
                {text}
              </li>
            ))}
          </ul>

          <div className="mt-5 flex flex-wrap items-center gap-3 sm:mt-7">
            <button type="button" onClick={close} className={buttonClass('primary', 'lg')}>
              Start practising
            </button>
            <button type="button" onClick={close} className={buttonClass('ghost', 'lg')}>
              Maybe later
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
