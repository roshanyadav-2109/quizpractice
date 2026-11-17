import Link from 'next/link'
import type { Metadata } from 'next'
import { getOppeExtra, oppeExtraPaths, oppeExtraTitles } from '@/lib/oppe-extra'
import { pageMetadata } from '@/lib/seo/metadata'
import { shortName } from '@/lib/seo/names'
import { artFor } from '@/lib/art'
import { Breadcrumb, SHELL, TitleCard } from '@/components/site/Page'
import { Art } from '@/components/ui/Art'
import { CaretRight } from '@/components/ui/icons'

/** Rendered once, served to everyone from the CDN, refreshed within the hour. */
export const revalidate = 3600

export const metadata: Metadata = pageMetadata({
  title: 'OPPE Extra Questions for IITM BS with Solutions',
  description:
    'Extra practice questions for the IITM BS OPPE, written topic by topic from basic to advanced in the three kinds of question an OPPE has, each with a reference solution and tests. Pick your course, then the topic.',
  path: oppeExtraPaths.index,
})

export default async function OppeExtraIndex() {
  const subjects = await getOppeExtra()

  return (
    <div className={`${SHELL} py-6`}>
      <Breadcrumb crumbs={[{ label: 'Home', href: '/' }, { label: 'OPPE extra questions' }]} />
      <TitleCard title={oppeExtraTitles.indexHeading} share />

      {subjects.length === 0 ? (
        <p className="mt-6 max-w-[60ch] text-ui text-ink-muted">The first courses are being added. Please come back soon.</p>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {subjects.map(({ subject, topics }) => (
            <li key={subject.id}>
              <Link
                href={oppeExtraPaths.hub(subject.slug)}
                className="flex h-full items-center gap-4 rounded-card border border-rule bg-surface p-4 transition-colors hover:border-rule-strong"
              >
                <Art src={artFor('subjects', subject.slug)} size={48} alt={shortName(subject)} />
                <span className="min-w-0 flex-1">
                  <span className="block text-card text-ink">{subject.name}</span>
                  <span className="block text-meta text-ink-muted">{topics.length === 1 ? '1 topic' : `${topics.length} topics`}</span>
                </span>
                <CaretRight size={16} aria-hidden="true" className="shrink-0 text-ink-faint" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
