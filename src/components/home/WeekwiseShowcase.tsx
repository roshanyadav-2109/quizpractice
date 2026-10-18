import Link from 'next/link'
import { artFor } from '@/lib/art'
import { shortName } from '@/lib/seo/names'
import { weekwisePaths, type WeekSubject } from '@/lib/weekwise'
import { Art } from '@/components/ui/Art'

/**
 * The home page's showcase of the Week-wise important questions: one card per course that has them, with its week numbers.
 * Plain links, so a crawler reaches every course page from the home page.
 */
export function WeekwiseShowcase({ subjects }: { subjects: WeekSubject[] }) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {subjects.map(({ subject, weeks }) => (
        <li key={subject.id}>
          <Link
            href={weekwisePaths.hub(subject.slug)}
            className="group flex h-full flex-col gap-3 rounded-card border border-rule bg-surface p-4 transition-colors hover:border-rule-strong"
          >
            <span className="flex items-center gap-3">
              <Art src={artFor('subjects', subject.slug)} size={40} alt={shortName(subject)} />
              <span className="min-w-0 text-card text-ink group-hover:underline group-hover:underline-offset-4">{shortName(subject)}</span>
            </span>
            <span className="flex items-center gap-1" aria-hidden="true">
              {weeks.map((week) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={week.weekNo} src={`/weekwise/week-${week.weekNo}.png`} alt="" width={32} height={32} className="h-8 w-8" />
              ))}
            </span>
            <span className="text-meta text-ink-muted">
              {weeks.length === 1 ? 'Week 1' : `Weeks 1 to ${weeks[weeks.length - 1].weekNo}`} with worked solutions
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
