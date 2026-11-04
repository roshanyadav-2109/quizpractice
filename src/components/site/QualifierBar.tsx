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

/**
 * What else is fixed to the bottom of the screen: the tallest short bar (a page's own "Start practising" bar on a
 * phone), which this one sits above, and whether a panel is open there (a paper being taken, the calculator, a
 * sheet or menu), which this one must not cover, so it steps aside.
 */
function otherBottomBars(own: HTMLElement | null): { lift: number; panel: boolean } {
  let lift = 0
  let panel = false
  for (const element of document.querySelectorAll<HTMLElement>('.fixed')) {
    if (element === own || own?.contains(element)) continue
    const box = element.getBoundingClientRect()
    if (box.height <= 0 || box.width <= window.innerWidth * 0.6 || Math.abs(box.bottom - window.innerHeight) >= 2) continue
    // A see-through layer over the whole screen (the study buddy's) is not a panel.
    if (getComputedStyle(element).pointerEvents === 'none') continue
    if (box.height < 200) lift = Math.max(lift, box.height)
    else panel = true
  }
  return { lift, panel }
}

/**
 * A strip fixed to the bottom of the screen, as on unknowniitians.com, pointing to the Qualifier important questions.
 * Where a page has its own bar at the bottom (on phones), this one sits just above it instead of covering it. Black in the
 * light theme, red in the dark theme (globals.css, .qs-imp-bar). The spacer keeps the end of the page clear of it.
 */
export function QualifierBar() {
  const pathname = usePathname()
  const bar = useRef<HTMLDivElement>(null)
  const [lift, setLift] = useState(0)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      const other = otherBottomBars(bar.current)
      setLift(other.lift)
      setHidden(other.panel)
    }
    const later = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    // After the new page has drawn its own bars, and again whenever a panel or sheet opens or closes.
    later()
    const late = window.setTimeout(measure, 600)
    const observer = new MutationObserver(later)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] })
    window.addEventListener('resize', later)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(late)
      observer.disconnect()
      window.removeEventListener('resize', later)
    }
  }, [pathname])

  return (
    <>
      <div aria-hidden="true" className="h-[4.5rem] lg:h-14" />
      <div
        ref={bar}
        role="region"
        aria-label="Qualifier important questions"
        style={{ bottom: lift, paddingBottom: lift ? undefined : 'env(safe-area-inset-bottom, 0px)' }}
        className={`qs-imp-bar fixed inset-x-0 z-40 ${hidden ? 'hidden' : 'flex'} flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-[0.8125rem] lg:h-14 lg:flex-nowrap lg:px-6 lg:py-0 lg:text-[0.9375rem]`}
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
