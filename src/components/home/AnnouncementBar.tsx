'use client'

import Link from 'next/link'
import { Inter_Tight } from 'next/font/google'
import { useEffect, useRef, useState } from 'react'
import { SHELL } from '@/components/site/Page'
import { ArrowRight } from '@/components/ui/icons'
import type { Announcement } from '@/lib/announcements'

/** The bar's own face: a tight grotesque, used for nothing else, so only the home page loads it. */
const interTight = Inter_Tight({ subsets: ['latin'], weight: ['500'], display: 'swap' })

/** How fast the line moves when it is too long for the screen. */
const PX_PER_SECOND = 45

/**
 * The bar under the header on the home page, held to it while the
 * page scrolls (it tucks under the header's 1px line, so no gap shows). One row, always: when
 * the announcements are wider than the screen they move across it, and stop
 * while the pointer is on them. The links are in the HTML as sent, so the
 * line works without JavaScript.
 */
export function AnnouncementBar({ items }: { items: Announcement[] }) {
  const viewport = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const [duration, setDuration] = useState<number | null>(null)

  useEffect(() => {
    const view = viewport.current
    const line = track.current
    if (!view || !line) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    const measure = () => {
      // The width of one copy of the line, measured before the second copy joins it.
      const width = line.scrollWidth / (line.dataset.copies === '2' ? 2 : 1)
      setDuration(!still.matches && width > view.clientWidth ? width / PX_PER_SECOND : null)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(view)
    return () => observer.disconnect()
  }, [items])

  if (items.length === 0) return null
  const moving = duration !== null

  return (
    <div
      className={`${interTight.className} sticky top-16 z-30 overflow-hidden text-white`}
      style={{
        backgroundColor: 'var(--announce-bg)',
        backgroundImage:
          'radial-gradient(rgba(255,255,255,0.2) 0.7px, transparent 1.1px), radial-gradient(120% 220% at 50% 120%, var(--announce-glow) 0%, transparent 55%)',
        backgroundSize: '5px 5px, 100% 100%',
      }}
    >
      <div className={`${SHELL} flex h-10 items-center gap-3`}>
        <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-[0.8125rem] tracking-[-0.01em] text-(--announce-ink)">
          Announcement
        </span>
        <div
          ref={viewport}
          className="relative min-w-0 flex-1 overflow-hidden"
          style={moving ? { maskImage: 'linear-gradient(90deg, #000 0, #000 24px, #000 calc(100% - 24px), transparent)' } : undefined}
        >
          <div
            ref={track}
            data-copies={moving ? 2 : 1}
            className="flex w-max hover:[animation-play-state:paused]"
            style={moving ? { animation: `announce-scroll ${duration}s linear infinite` } : undefined}
          >
            <Line items={items} />
            {moving ? <Line items={items} hidden /> : null}
          </div>
        </div>
      </div>
    </div>
  )
}

function Line({ items, hidden = false }: { items: Announcement[]; hidden?: boolean }) {
  return (
    <ul className="flex shrink-0 items-center gap-10 pr-10" aria-hidden={hidden || undefined}>
      {items.map((item) => (
        <li key={item.key}>
          <Link
            href={item.href}
            tabIndex={hidden ? -1 : undefined}
            className="group inline-flex items-center gap-2 whitespace-nowrap text-[0.9375rem] tracking-[-0.01em] hover:underline hover:underline-offset-4"
          >
            {item.text}
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-(--announce-ink) transition-transform group-hover:translate-x-0.5">
              <ArrowRight className="h-3 w-3" aria-hidden />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
