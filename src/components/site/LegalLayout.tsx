'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

interface Entry {
  id: string
  label: string
}

/**
 * A legal page in two columns: the section headings down the left, the text across the rest of the width. The headings
 * are read from the text itself (every h2 inside it), so the list can never drift from the page, and the one being read
 * is marked as the page scrolls. Below the large breakpoint the list is not shown and the text takes the whole width.
 */
export function LegalLayout({ children }: { children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null)
  const [entries, setEntries] = useState<Entry[]>([])
  const [active, setActive] = useState('')

  useEffect(() => {
    const headings = Array.from(body.current?.querySelectorAll<HTMLHeadingElement>('h2') ?? [])
    const list = headings.map((heading, index) => {
      if (!heading.id) heading.id = `section-${index + 1}`
      return { id: heading.id, label: heading.textContent ?? '' }
    })
    setEntries(list)
    setActive(list[0]?.id ?? '')

    const onScroll = () => {
      // The last heading that has passed under the sticky header.
      let current = headings[0]?.id ?? ''
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= 120) current = heading.id
      }
      setActive(current)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <div className="grid gap-x-14 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <aside className="hidden lg:block">
        <nav aria-label="Sections" className="sticky top-24 max-h-[calc(100dvh-8rem)] overflow-y-auto pr-2">
          <ol className="flex flex-col border-l border-rule">
            {entries.map((entry) => (
              <li key={entry.id}>
                <a
                  href={`#${entry.id}`}
                  aria-current={entry.id === active ? 'location' : undefined}
                  className={`-ml-px block border-l-2 py-1.5 pr-2 pl-4 text-ui leading-snug transition-colors ${
                    entry.id === active ? 'border-ink font-medium text-ink' : 'border-transparent text-ink-muted hover:text-ink'
                  }`}
                >
                  {entry.label}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </aside>
      <div ref={body}>{children}</div>
    </div>
  )
}
