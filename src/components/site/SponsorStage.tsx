'use client'

import { useCallback, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { X } from '@/components/ui/icons'

/** Ads that have played since the page was opened: moving to the next question must not start one again. */
const played = new Set<string>()

/** Closed ads, also kept in sessionStorage where the browser allows it. */
const closedNow = new Set<string>()
const CLOSED = 'qs-ad-closed:'
const CHANGED = 'qs-ad-closed'

function isClosed(id: string): boolean {
  if (closedNow.has(id)) return true
  try {
    return sessionStorage.getItem(CLOSED + id) === '1'
  } catch {
    return false
  }
}

function subscribe(notify: () => void) {
  window.addEventListener(CHANGED, notify)
  return () => window.removeEventListener(CHANGED, notify)
}

/**
 * Holds one ad. Its opening waits until the ad is on the screen and plays once (.ad-stage, globals.css). Inside a paper
 * it can also be closed, and then stays away until the tab is closed.
 */
export function SponsorStage({
  id,
  closable = false,
  className = '',
  children,
}: {
  id: string
  closable?: boolean
  className?: string
  children: ReactNode
}) {
  const stage = useRef<HTMLElement>(null)
  const closed = useSyncExternalStore(
    subscribe,
    useCallback(() => closable && isClosed(id), [closable, id]),
    () => false,
  )

  useLayoutEffect(() => {
    const element = stage.current
    if (!element) return
    if (played.has(id)) {
      element.dataset.done = ''
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        element.dataset.seen = ''
        played.add(id)
        observer.disconnect()
      },
      { threshold: 0.6 },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [id, closed])

  if (closed) return null

  function close() {
    closedNow.add(id)
    try {
      sessionStorage.setItem(CLOSED + id, '1')
    } catch {
      // Storage is off: closed until the page is loaded again.
    }
    window.dispatchEvent(new Event(CHANGED))
  }

  return (
    <section
      ref={stage}
      aria-label="Sponsored"
      data-nosnippet=""
      data-closable={closable ? '' : undefined}
      className={`ad-stage ${className}`}
    >
      {closable ? (
        <div className="relative h-full">
          {children}
          <button
            type="button"
            onClick={close}
            aria-label="Close ad"
            className="absolute top-1.5 right-1.5 z-10 grid h-7 w-7 place-items-center rounded-full bg-black/40 text-white transition-colors before:absolute before:-inset-2 before:content-[''] hover:bg-black/70"
          >
            <X size={14} weight="bold" aria-hidden="true" />
          </button>
        </div>
      ) : (
        children
      )}
    </section>
  )
}
