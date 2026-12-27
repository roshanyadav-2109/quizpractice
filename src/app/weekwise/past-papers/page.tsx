import Link from 'next/link'
import type { Metadata } from 'next'
import { getPyqCourses, pyqPath } from '@/lib/weekwise-pyq'
import { pageMetadata } from '@/lib/seo/metadata'
import { artFor } from '@/lib/art'
import { Art } from '@/components/ui/Art'
import { SHELL, TitleCard } from '@/components/site/Page'
import { weekwisePaths } from '@/lib/weekwise'

export const revalidate = 3600

export const metadata: Metadata = pageMetadata({
  title: 'Week-wise PYQ for IITM BS Courses with Solutions',
  description: 'Past paper questions of IITM BS courses grouped by the week of the syllabus they test, with the exam, year and type to filter by, and a worked solution for each.',
  path: '/weekwise/past-papers',
})

export default async function WeekwisePyqIndex() {
  const courses = await getPyqCourses().catch(() => [])
  return (
    <div className={`${SHELL} py-6`}>
      <TitleCard back={weekwisePaths.index} title="Week-wise PYQ for IITM BS courses" share />
      <ul className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
        {courses.map(({ subject }) => (
          <li key={subject.id}>
            <Link
              href={pyqPath(subject.slug)}
              className="group flex h-full items-center gap-2.5 rounded-card border border-rule bg-surface p-3 transition-colors hover:border-rule-strong sm:gap-4 sm:p-4"
            >
              <Art src={artFor('subjects', subject.slug)} size={48} alt={subject.name} />
              <span className="min-w-0 text-ui leading-snug text-ink group-hover:underline group-hover:underline-offset-4 sm:text-card">{subject.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
