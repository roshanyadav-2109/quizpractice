import Link from 'next/link'
import { artFor } from '@/lib/art'
import { weekwisePaths, type WeekSubject } from '@/lib/weekwise'
import { Art } from '@/components/ui/Art'

/**
 * The home page's showcase of the Week-wise important questions: one card per course that has them.
 * Plain links, so a crawler reaches every course page from the home page.
 */
export function WeekwiseShowcase({ subjects }: { subjects: WeekSubject[] }) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {subjects.map(({ subject }) => (
        <li key={subject.id}>
          <Link
            href={weekwisePaths.hub(subject.slug)}
            className="group flex h-full items-center gap-4 rounded-card border border-rule bg-surface p-4 transition-colors hover:border-rule-strong"
          >
            <Art src={artFor('subjects', subject.slug)} size={48} alt={subject.name} />
            <span className="min-w-0 text-card text-ink group-hover:underline group-hover:underline-offset-4">{subject.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
