import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getWeekwiseSubject, weekwisePaths, weekwiseTitles } from '@/lib/weekwise'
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
  const data = await getWeekwiseSubject((await params).subject)
  if (!data) return { title: 'Course not found', robots: { index: false } }
  const short = shortName(data.subject)
  return pageMetadata({
    title: `${short} Week-wise Important Questions with Solutions`,
    description: `Extra important questions for every week of IITM BS ${data.subject.name}, based on the recent, changing patterns of the exams, from basic to advanced, each with a worked solution. ${data.weeks.length === 1 ? 'Week 1' : `Weeks 1 to ${data.weeks[data.weeks.length - 1].weekNo}`} are ready.`,
    path: weekwisePaths.hub(data.subject.slug),
  })
}

export default async function WeekwiseHub({ params }: { params: Params }) {
  const data = await getWeekwiseSubject((await params).subject)
  if (!data) notFound()
  const { subject, weeks } = data
  const short = shortName(subject)
  const art = artFor('subjects', subject.slug)
  const frames = await subjectFrames(subject.slug)
  const alts = branchCrumbs(frames, [{ label: `${short} week-wise` }])

  return (
    <div className={`${SHELL} py-6`}>
      <BranchBreadcrumb
        crumbs={frames.length ? alts[frames[0].slug] : [{ label: 'Home', href: '/' }, { label: 'Week-wise questions', href: weekwisePaths.index }, { label: short }]}
        alts={alts}
        subject={subject.slug}
      />
      <TitleCard
        back={weekwisePaths.index}
        icon={art ? <Art src={art} size={48} alt={short} /> : undefined}
        title={weekwiseTitles.hubHeading(subject)}
        share
      />

      <Link
        href={`/weekwise/${subject.slug}/past-papers`}
        className="mt-6 flex items-center justify-between gap-4 rounded-card border border-rule bg-surface px-4 py-4 transition-colors hover:border-rule-strong"
      >
        <span className="min-w-0">
          <span className="block text-ui font-medium text-ink">Past paper questions by week</span>
          <span className="block text-meta text-ink-muted">Real {short} questions from past exams, grouped by the week they test</span>
        </span>
        <CaretRight size={16} aria-hidden="true" className="shrink-0 text-ink-faint" />
      </Link>

      <ol className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        {weeks.map((week) => (
          <li key={week.weekNo}>
            <Link
              href={weekwisePaths.week(subject.slug, week.weekNo)}
              className="flex h-full items-center gap-4 rounded-card border border-rule bg-surface px-4 py-4 transition-colors hover:border-rule-strong"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/weekwise/week-${week.weekNo}.png`} alt="" width={48} height={48} className="h-12 w-12 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-ui font-medium text-ink">Week {week.weekNo}</span>
                <ProgressBar setId={week.setId} className="mt-2" />
              </span>
              <CaretRight size={16} aria-hidden="true" className="shrink-0 text-ink-faint" />
            </Link>
          </li>
        ))}
      </ol>

      <section className="mt-8">
        <h2 className="text-card font-medium text-ink">What these questions are</h2>
        <p className="mt-2 text-ui leading-relaxed text-ink-muted">
          IITM BS exams keep changing the way they ask questions, so these extra practice questions are built on the recent, changing patterns of the {subject.name} papers, week by week, following the course outline. Within a week the questions go from basic to advanced, with numerical
          answers, single-choice and multiple-choice questions, and diagrams where the topic has them. Every question has a worked solution, one
          step at a time. The past papers themselves are on the{' '}
          <Link href={paths.subject(subject.slug)} className="text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink">
            {short} PYQ page
          </Link>
          .
        </p>
      </section>
    </div>
  )
}
