'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowUpRight } from '@/components/ui/icons'
import { ImpTag } from './ImpTag'

const COURSES = [
  { slug: 'maths-1', label: 'Maths 1' },
  { slug: 'statistics-1', label: 'Stats 1' },
  { slug: 'computational-thinking', label: 'CT' },
]

/** The tallest other bar fixed to the bottom of the screen (a page's own "Start practising" bar on a phone), in pixels. */
function otherBottomBars(own: HTMLElement | null): number {
  let height = 0
  for (const element of document.querySelectorAll<HTMLElement>('.fixed')) {
    if (element === own || own?.contains(element)) continue
    const box = element.getBoundingClientRect()
    if (box.height > 0 && box.height < 200 && box.width > window.innerWidth * 0.6 && Math.abs(box.bottom - window.innerHeight) < 2) {
      height = Math.max(height, box.height)
    }
  }
  return height
}

/**
 * A strip fixed to the bottom of the home page, as on unknowniitians.com, pointing to the Qualifier important questions.
 * Where a page has its own bar at the bottom (on phones), this one sits just above it instead of covering it. Black in the
 * light theme, red in the dark theme (globals.css, .qs-imp-bar). The spacer keeps the end of the page clear of it.
 */
export function QualifierBar() {
  const pathname = usePathname()
  const bar = useRef<HTMLDivElement>(null)
  const [lift, setLift] = useState(0)

  useEffect(() => {
    const measure = () => setLift(otherBottomBars(bar.current))
    // After the new page has drawn its own bars.
    const frame = requestAnimationFrame(measure)
    const late = window.setTimeout(measure, 600)
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(late)
      window.removeEventListener('resize', measure)
    }
  }, [pathname])

  // On the home page only.
  if (pathname !== '/') return null

  return (
    <>
      <div aria-hidden="true" className="h-[4.5rem] lg:h-14" />
      <div
        ref={bar}
        role="region"
        aria-label="Qualifier important questions"
        style={{ bottom: lift, paddingBottom: lift ? undefined : 'env(safe-area-inset-bottom, 0px)' }}
        className="qs-imp-bar fixed inset-x-0 z-40 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-[0.8125rem] lg:h-14 lg:flex-nowrap lg:px-6 lg:py-0 lg:text-[0.9375rem]"
      >
        <span className="inline-flex items-center gap-2">
          <ImpTag />
          <span className="font-medium">
            <span className="lg:hidden">Top 100 Qualifier important questions:</span>
            <span className="hidden lg:inline">Access the top 100 important questions for the Qualifier now:</span>
          </span>
        </span>
        <span className="inline-flex items-center gap-x-3">
          {COURSES.map((course) => (
            <Link
              key={course.slug}
              href={`/important-questions/${course.slug}/qualifier`}
              className="inline-flex items-center gap-1 font-semibold underline decoration-current/50 underline-offset-4 hover:decoration-current"
            >
              {course.label}
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          ))}
        </span>
      </div>
    </>
  )
}
