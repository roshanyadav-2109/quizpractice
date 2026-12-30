import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getPyq, getPyqQuestions, pyqPath, viewOf, type PyqFilters } from '@/lib/weekwise-pyq'
import { FilterRow, FilterSelect } from '@/components/site/FilterSelect'
import { weekwisePaths } from '@/lib/weekwise'
import { paths } from '@/lib/seo/paths'
import { buttonClass } from '@/components/ui/primitives'
import { pageMetadata } from '@/lib/seo/metadata'
import { shortName } from '@/lib/seo/names'
import { artFor } from '@/lib/art'
import { PaperQuestion } from '@/components/seo/PaperQuestion'
import { SHELL, TitleCard } from '@/components/site/Page'
import { BranchBreadcrumb } from '@/components/site/BranchBreadcrumb'
import { branchCrumbs, subjectFrames } from '@/lib/branches'
import { Art } from '@/components/ui/Art'

type Params = Promise<{ subject: string }>
type Search = Promise<{ [key: string]: string | string[] | undefined }>

const PAGE_SIZE = 10

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)
const num = (value: string | string[] | undefined) => {
  const parsed = Number(one(value))
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}
const filtersOf = (search: { [key: string]: string | string[] | undefined }): PyqFilters & { page: number } => ({
  exam: one(search.exam) || undefined,
  week: num(search.week),
  year: num(search.year),
  type: one(search.type) || undefined,
  page: num(search.page) ?? 1,
})

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
  const data = await getPyq((await params).subject)
  if (!data) return { title: 'Past papers not found', robots: { index: false } }
  const filtered = Object.values(filtersOf(await searchParams)).some((value) => value && value !== 1)
  const short = shortName(data.subject)
  return {
    ...pageMetadata({
      title: `${short} Week-wise PYQ with Solutions`,
      description: `Past paper questions of IITM BS ${data.subject.name} grouped by the week of the syllabus they test, with the exam, year and type to filter by, and a worked solution for each.`,
      path: pyqPath(data.subject.slug),
    }),
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  }
}

export default async function WeekwisePyq({ params, searchParams }: { params: Params; searchParams: Search }) {
  const slug = (await params).subject
  const data = await getPyq(slug)
  if (!data) notFound()
  const { page, ...filters } = filtersOf(await searchParams)
  const view = viewOf(data, filters)
  const pages = Math.max(1, Math.ceil(view.total / PAGE_SIZE))
  const current = Math.min(page, pages)
  const slice = view.list.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const questions = await getPyqQuestions(slice.map((row) => row.questionId))

  const short = shortName(data.subject)
  const art = artFor('subjects', data.subject.slug)
  const frames = await subjectFrames(data.subject.slug)
  const alts = branchCrumbs(frames, [{ label: `${short} week-wise`, href: weekwisePaths.hub(data.subject.slug) }, { label: 'Past papers by week' }])
  const topic = new Map(data.weeks.map((week) => [week.weekNo, week.topic]))
  const to = (change: Partial<PyqFilters>, extra: { page?: number } = {}) => pyqPath(data.subject.slug, { ...filters, ...change, ...extra })

  return (
    <div className={`${SHELL} py-6`}>
      <BranchBreadcrumb
        crumbs={frames.length ? alts[frames[0].slug] : [{ label: 'Home', href: '/' }, { label: 'Week-wise questions', href: weekwisePaths.index }, { label: short, href: weekwisePaths.hub(data.subject.slug) }, { label: 'Past papers by week' }]}
        alts={alts}
        subject={data.subject.slug}
      />
      <TitleCard
        back={weekwisePaths.hub(data.subject.slug)}
        icon={art ? <Art src={art} size={48} alt={short} /> : undefined}
        title={`${short} week-wise PYQ`}
        share
      />

      <p className="mt-4 text-ui leading-relaxed text-ink-muted">
        Real past paper questions of {data.subject.name}, grouped by the week of the course they test. Pick a week to revise one topic at a time, or narrow by exam, year and question type.
      </p>

      <FilterRow>
        <FilterSelect name="week" label="Week" allLabel="All weeks" options={view.weeks.map((item) => ({ value: String(item.value), label: item.label }))} value={filters.week ? String(filters.week) : null} />
        <FilterSelect name="exam" label="Exam" allLabel="All exams" options={view.exams.map((item) => ({ value: item.value, label: item.label }))} value={filters.exam ?? null} />
        <FilterSelect name="year" label="Year" allLabel="All years" options={view.years.map((item) => ({ value: String(item.value), label: item.label }))} value={filters.year ? String(filters.year) : null} />
        <FilterSelect name="type" label="Question type" allLabel="All types" options={view.types.map((item) => ({ value: item.value, label: item.label }))} value={filters.type ?? null} />
      </FilterRow>

      <div className="mt-6 flex flex-col gap-4">
        {slice.map((row) => {
          const question = questions.get(row.questionId)
          if (!question) return null
          return (
            <div key={row.questionId} className="flex flex-col gap-2">
              <p className="text-meta text-ink-faint">
                {row.examName}
                {row.year ? ` ${row.year}` : ''}
              </p>
              <PaperQuestion question={question} copies={[]} hideMarks />
              {/* The answer, the worked solution, the educator's video and whiteboard are on the practice screen, at this question. */}
              <Link href={`${paths.practice(row.setId, 'learning')}&q=${row.number}`} prefetch={false} className={buttonClass('outline', 'md', 'w-fit')}>
                Open with solution
              </Link>
            </div>
          )
        })}
        {!slice.length ? <p className="text-ui text-ink-muted">No questions match these filters.</p> : null}
      </div>

      {pages > 1 ? (
        <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-3">
          {current > 1 ? (
            <Link href={to({}, { page: current - 1 })} className="rounded-card border border-rule bg-surface px-4 py-2 text-ui text-ink hover:border-rule-strong">
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-meta text-ink-faint tabular-nums">
            Page {current} of {pages}
          </span>
          {current < pages ? (
            <Link href={to({}, { page: current + 1 })} className="rounded-card border border-rule bg-surface px-4 py-2 text-ui text-ink hover:border-rule-strong">
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  )
}
