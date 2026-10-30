import Link from 'next/link'
import type { Metadata } from 'next'
import { getImportant, importantPaths, importantTitles } from '@/lib/important'
import { pageMetadata } from '@/lib/seo/metadata'
import { shortName } from '@/lib/seo/names'
import { artFor } from '@/lib/art'
import { Breadcrumb, SHELL, TitleCard } from '@/components/site/Page'
import { Art } from '@/components/ui/Art'
import { CaretRight } from '@/components/ui/icons'

/** Rendered once, served to everyone from the CDN, refreshed within the hour. */
export const revalidate = 3600

export const metadata: Metadata = pageMetadata({
  title: 'Important Questions for IITM BS Exams with Solutions',
  description:
    'The questions most worth practising before each IITM BS exam, picked from the patterns asked since 2023, with step-by-step solutions. Pick your course, then the exam.',
  path: importantPaths.index,
})

export default async function ImportantIndex() {
  const subjects = await getImportant()

  return (
    <div className={`${SHELL} py-6`}>
      <Breadcrumb crumbs={[{ label: 'Home', href: '/' }, { label: 'Important questions' }]} />
      <TitleCard title={importantTitles.indexHeading} share />

      {subjects.length === 0 ? (
        <p className="mt-6 max-w-[60ch] text-ui text-ink-muted">The first courses are being added. Please come back soon.</p>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {subjects.map(({ subject }) => (
            <li key={subject.id}>
              <Link
                href={importantPaths.hub(subject.slug)}
                className="flex h-full items-center gap-4 rounded-card border border-rule bg-surface p-4 transition-colors hover:border-rule-strong"
              >
                <Art src={artFor('subjects', subject.slug)} size={48} alt={shortName(subject)} />
                <span className="min-w-0 flex-1 text-card text-ink">{subject.name}</span>
                <CaretRight size={16} aria-hidden="true" className="shrink-0 text-ink-faint" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
