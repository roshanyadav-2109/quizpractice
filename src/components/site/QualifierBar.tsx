import Link from 'next/link'
import { importantPaths } from '@/lib/important'
import { ArrowUpRight } from '@/components/ui/icons'
import { ImpTag } from './ImpTag'

const COURSES = [
  { slug: 'maths-1', label: 'Maths 1' },
  { slug: 'statistics-1', label: 'Stats 1' },
  { slug: 'computational-thinking', label: 'CT' },
]

/**
 * A strip fixed to the bottom of the screen on wide screens, as on unknowniitians.com, pointing to the Qualifier important
 * questions. Phones and tablets already have their own bottom bars on several pages, so it stays off there; the spacer
 * keeps the end of the footer from sitting under it.
 */
export function QualifierBar() {
  return (
    <>
      <div aria-hidden="true" className="hidden h-14 lg:block" />
      <div
        role="region"
        aria-label="Qualifier important questions"
        className="fixed inset-x-0 bottom-0 z-40 hidden h-14 items-center justify-center gap-x-3 bg-[#0b0b0b] px-6 text-[0.9375rem] text-white lg:flex"
      >
        <ImpTag />
        <span className="font-medium">Access the top 100 important questions for the Qualifier now:</span>
        {COURSES.map((course) => (
          <Link
            key={course.slug}
            href={importantPaths.exam(course.slug, 'qualifier')}
            className="inline-flex items-center gap-1 font-semibold underline decoration-white/50 underline-offset-4 hover:decoration-white"
          >
            {course.label}
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        ))}
      </div>
    </>
  )
}
