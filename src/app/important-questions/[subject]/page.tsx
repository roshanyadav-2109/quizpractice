import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getImportantSubject, importantPaths, importantTitles } from '@/lib/important'
import { pageMetadata } from '@/lib/seo/metadata'
import { paths } from '@/lib/seo/paths'
import { shortName } from '@/lib/seo/names'
import { artFor } from '@/lib/art'
import { SHELL, TitleCard } from '@/components/site/Page'
import { BranchBreadcrumb } from '@/components/site/BranchBreadcrumb'
import { branchCrumbs, subjectFrames } from '@/lib/branches'
import { ProgressBar } from '@/components/seo/ProgressBar'
import { Art } from '@/components/ui/Art'
import { CaretRight } from '@/components/ui/icons'

/** Rendered once, served to everyone from the CDN, refreshed within the hour. */
export const revalidate = 3600

type Params = Promise<{ subject: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = await getImportantSubject((await params).subject)
  if (!data) return { title: 'Course not found', robots: { index: false } }
  const short = shortName(data.subject)
  return pageMetadata({
    title: `${short} Important Questions with Solutions`,
    description: `The questions most worth practising before each IITM BS ${data.subject.name} exam, picked from the patterns asked since 2023, each with a worked solution.`,
    path: importantPaths.hub(data.subject.slug),
  })
}

export default async function ImportantHub({ params }: { params: Params }) {
  const data = await getImportantSubject((await params).subject)
  if (!data) notFound()
  const { subject, exams } = data
  const short = shortName(subject)
  const art = artFor('subjects', subject.slug)
  const frames = await subjectFrames(subject.slug)
  const alts = branchCrumbs(frames, [{ label: `${short} important questions` }])

  return (
    <div className={`${SHELL} py-6`}>
      <BranchBreadcrumb
        crumbs={frames.length ? alts[frames[0].slug] : [{ label: 'Home', href: '/' }, { label: 'Important questions', href: importantPaths.index }, { label: short }]}
        alts={alts}
        subject={subject.slug}
      />
      <TitleCard
        back={importantPaths.index}
        icon={art ? <Art src={art} size={48} alt={short} /> : undefined}
        title={importantTitles.hubHeading(subject)}
        share
      />

      <ol className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        {exams.map((entry) => (
          <li key={entry.exam}>
            <Link
              href={importantPaths.exam(subject.slug, entry.exam)}
              className="flex h-full items-center gap-4 rounded-card border border-rule bg-surface px-4 py-4 transition-colors hover:border-rule-strong"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-ui font-medium text-ink">{entry.examName}</span>
                <span className="mt-0.5 block text-meta text-ink-muted tabular-nums">{entry.questions} questions</span>
                <ProgressBar setId={entry.setId} className="mt-2" />
              </span>
              <CaretRight size={16} aria-hidden="true" className="shrink-0 text-ink-faint" />
            </Link>
          </li>
        ))}
      </ol>

      <section className="mt-8">
        <h2 className="text-card font-medium text-ink">What these questions are</h2>
        <p className="mt-2 text-ui leading-relaxed text-ink-muted">
          The questions most worth practising before each {subject.name} exam. They cover every kind of question the exam has asked since 2023,
          and each has a worked solution, one step at a time. The past papers themselves are on the{' '}
          <Link href={paths.subject(subject.slug)} className="text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink">
            {short} PYQ page
          </Link>
          .
        </p>
      </section>
    </div>
  )
}
