import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getOppeExtraSubject, oppeExtraPaths, oppeExtraTitles } from '@/lib/oppe-extra'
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
  const data = await getOppeExtraSubject((await params).subject)
  if (!data) return { title: 'Course not found', robots: { index: false } }
  const short = shortName(data.subject)
  return pageMetadata({
    title: `${short} OPPE Extra Questions with Solutions`,
    description: `Extra practice questions for the IITM BS ${data.subject.name} OPPE, written topic by topic from basic to advanced, in the three kinds of question an OPPE has, each with a reference solution and tests. ${data.topics.length} topics are ready.`,
    path: oppeExtraPaths.hub(data.subject.slug),
  })
}

export default async function OppeExtraHub({ params }: { params: Params }) {
  const data = await getOppeExtraSubject((await params).subject)
  if (!data) notFound()
  const { subject, topics } = data
  const short = shortName(subject)
  const art = artFor('subjects', subject.slug)
  const frames = await subjectFrames(subject.slug)
  const alts = branchCrumbs(frames, [{ label: `${short} OPPE extra` }])

  return (
    <div className={`${SHELL} py-6`}>
      <BranchBreadcrumb
        crumbs={frames.length ? alts[frames[0].slug] : [{ label: 'Home', href: '/' }, { label: 'OPPE extra questions', href: oppeExtraPaths.index }, { label: short }]}
        alts={alts}
        subject={subject.slug}
      />
      <TitleCard back={oppeExtraPaths.index} icon={art ? <Art src={art} size={48} alt={short} /> : undefined} title={oppeExtraTitles.hubHeading(subject)} share />

      <ol className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        {topics.map((topic) => (
          <li key={topic.setId}>
            <Link
              href={paths.practice(topic.setId, 'learning')}
              prefetch={false}
              className="flex h-full items-center gap-4 rounded-card border border-rule bg-surface px-4 py-4 transition-colors hover:border-rule-strong"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-ui font-medium text-ink">{topic.topic}</span>
                <span className="block text-meta text-ink-muted">{topic.questions} questions, easy to hard</span>
                <ProgressBar setId={topic.setId} className="mt-2" />
              </span>
              <CaretRight size={16} aria-hidden="true" className="shrink-0 text-ink-faint" />
            </Link>
          </li>
        ))}
      </ol>

      <section className="mt-8">
        <h2 className="text-card font-medium text-ink">What these questions are</h2>
        <p className="mt-2 text-ui leading-relaxed text-ink-muted">
          Extra practice for the {subject.name} OPPE, written by topic. Inside every topic the questions go from basic to advanced and come in
          the three kinds an OPPE has: short Data types functions, Data Processing functions over lists and records, and whole input and output
          programs. Each question has a reference solution and tests, some shown and some hidden, run in your browser. The past OPPE papers are on the{' '}
          <Link href={paths.subject(subject.slug)} className="text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink">
            {short} PYQ page
          </Link>
          .
        </p>
      </section>
    </div>
  )
}
