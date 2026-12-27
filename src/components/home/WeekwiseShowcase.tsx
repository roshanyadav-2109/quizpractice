import Link from 'next/link'
import { artFor } from '@/lib/art'
import { weekwisePaths } from '@/lib/weekwise'
import { Art } from '@/components/ui/Art'

/**
 * The home page's showcase of the Week-wise important questions: one card per course that has them.
 * Plain links, so a crawler reaches every course page from the home page.
 */
export function WeekwiseShowcase({ subjects, hrefOf = weekwisePaths.hub }: { subjects: { subject: { id: string; name: string; slug: string } }[]; hrefOf?: (slug: string) => string }) {
  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {subjects.map(({ subject }) => (
        <li key={subject.id}>
          <Link
            href={hrefOf(subject.slug)}
            className="group flex h-full items-center gap-2.5 rounded-card border border-rule bg-surface p-3 transition-colors hover:border-rule-strong sm:gap-4 sm:p-4"
          >
            <Art src={artFor('subjects', subject.slug)} size={48} alt={subject.name} />
            <span className="min-w-0 text-ui leading-snug text-ink group-hover:underline group-hover:underline-offset-4 sm:text-card">{subject.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
