import Link from 'next/link'
import type { ReactNode } from 'react'
import { getSeoCatalogue, type PaperEntry, type SeoCatalogue } from '@/lib/seo/catalogue'
import { collectionPage } from '@/lib/seo/jsonld'
import { paths } from '@/lib/seo/paths'
import { plural, sittingDate, yearSpan } from '@/lib/seo/names'
import { getActiveStudents } from '@/lib/queries'
import { formatCount } from '@/lib/format'
import { JsonLd } from '@/components/seo/JsonLd'
import { PaperTable } from '@/components/seo/PaperTable'
import { Faq, type FaqItem } from '@/components/seo/Faq'
import { ArticleTable, SeoArticle, SeoHeading, SeoIntro } from '@/components/catalogue/SeoArticle'
import { ExamPaperBrowser } from '@/components/catalogue/ExamPaperBrowser'
import { browserData, yearsOf } from '@/components/catalogue/browser-data'
import { Spotlight } from '@/components/site/Spotlight'
import { Breadcrumb, SHELL, TitleCard } from '@/components/site/Page'

/**
 * The pages named for what a student is looking for rather than for an exam or a year — /mock-test, /quiz-practice,
 * /answer-key — built the way the exam and year pages are: the papers view first (every paper, the same filters, the
 * newest cards), then the reading half, with the exams as a table, the page's own sections, the latest papers and the
 * questions people ask. One copy for everyone from the CDN.
 */

export interface IntentExam {
  slug: string
  name: string
  path: string
  papers: PaperEntry[]
  subjects: number
}

export interface IntentData {
  catalogue: SeoCatalogue
  papers: PaperEntry[]
  exams: IntentExam[]
  years: number[]
  questions: number
  subjects: number
  updated: string | null
}

/** Everything the intent pages count: every paper, by exam. */
export async function intentData(): Promise<IntentData> {
  const catalogue = await getSeoCatalogue()
  const papers = catalogue.papers
  const exams = catalogue.examTypes
    .map((examType) => {
      const list = papers.filter((paper) => paper.examType.id === examType.id)
      return {
        slug: examType.slug,
        name: examType.name,
        path: paths.exam(examType.slug),
        papers: list,
        subjects: new Set(list.map((paper) => paper.subject.id)).size,
      }
    })
    .filter((exam) => exam.papers.length > 0)
  return {
    catalogue,
    papers,
    exams,
    years: yearsOf(papers),
    questions: papers.reduce((sum, paper) => sum + paper.questionCount, 0),
    subjects: new Set(papers.map((paper) => paper.subject.id)).size,
    updated: papers.map((paper) => paper.updatedAt).filter(Boolean).sort().at(-1) ?? null,
  }
}

const LATEST = 12

export async function IntentHub({
  data,
  path,
  crumb,
  heading,
  subtitle,
  article,
  lead,
  statsTitle,
  examColumn,
  examLink,
  children,
  latestTitle,
  faq,
  paged = true,
}: {
  data: IntentData
  path: string
  /** The breadcrumb's last step, e.g. "Mock tests". */
  crumb: string
  heading: string
  subtitle?: ReactNode
  /** The reading half's title, e.g. "More on IITM BS mock tests". */
  article: string
  lead: ReactNode
  statsTitle: string
  /** The exams table's first column, e.g. "Mock tests". */
  examColumn: string
  /** Each exam's link text in that table, e.g. "Quiz 1 mock tests". */
  examLink: (exam: IntentExam) => string
  /** The page's own sections, between the exams table and the latest papers. */
  children?: ReactNode
  latestTitle: string
  faq: FaqItem[]
  /**
   * Whether the cards page on to the all-papers list. Off for a hub of papers from more than one exam but not all of
   * them (OPPE 1 and OPPE 2), which that list cannot show by itself: the hub's own tables then reach every paper.
   */
  paged?: boolean
}) {
  const { catalogue, papers, exams, years } = data
  const active = await getActiveStudents()
  const browser = browserData(catalogue, papers, active)

  return (
    <div className={`${SHELL} py-6`}>
      <JsonLd
        data={collectionPage({
          path,
          name: heading,
          description: `${heading}: ${formatCount(papers.length)} IITM BS papers, by exam.`,
          crumbs: [
            { name: 'Home', path: '/' },
            { name: crumb, path },
          ],
          items: exams.map((exam) => ({ name: examLink(exam), path: exam.path })),
          modified: data.updated,
        })}
      />

      <Spotlight placement="papers" shared className="mb-6" />
      <Breadcrumb crumbs={[{ label: 'Home', href: '/' }, { label: crumb }]} />
      <TitleCard title={heading} subtitle={subtitle} share />

      <ExamPaperBrowser
        base={{}}
        exam={{
          value: '',
          options: exams.map((exam) => ({ value: exam.slug, label: exam.name, href: exam.path })),
          allHref: '/papers',
        }}
        year={{
          value: '',
          options: years.map((year) => ({ value: String(year), label: String(year), href: paths.year(year) })),
        }}
        {...browser}
        pages={paged ? browser.pages : 1}
      />

      <SeoArticle title={article}>
        <SeoIntro
          lead={lead}
          statsTitle={statsTitle}
          stats={[
            { label: 'Papers', value: formatCount(papers.length) },
            { label: 'Exams', value: String(exams.length) },
            { label: 'Subjects', value: String(data.subjects) },
            { label: 'Questions', value: formatCount(data.questions) },
            { label: 'Years', value: yearSpan(years) },
          ]}
          updated={data.updated}
        />

        <section aria-labelledby="by-exam">
          <SeoHeading id="by-exam">{examColumn} by exam</SeoHeading>
          <ArticleTable
            caption={`${examColumn} by exam`}
            head={['Exam', 'Papers', 'Subjects', 'Years', 'Latest paper']}
            widths={['34%', '14%', '14%', '18%', '20%']}
            minWidth="36rem"
            rows={exams.map((exam) => ({
              key: exam.slug,
              cells: [
                <Link key="exam" href={exam.path}>
                  {examLink(exam)}
                </Link>,
                <span key="papers" className="tabular-nums">
                  {formatCount(exam.papers.length)}
                </span>,
                <span key="subjects" className="tabular-nums">
                  {exam.subjects}
                </span>,
                <span key="years" className="whitespace-nowrap">
                  {yearSpan(yearsOf(exam.papers))}
                </span>,
                <span key="latest" className="whitespace-nowrap">
                  {sittingDate(exam.papers[0]?.sessionDate ?? null)}
                </span>,
              ],
            }))}
          />
          <p className="mt-4">
            Every paper is listed on its exam&rsquo;s page by subject and year; all{' '}
            {plural(papers.length, 'paper')}, newest first, are on <Link href="/papers">all question papers</Link>.
          </p>
        </section>

        {children}

        <section aria-labelledby="latest">
          <SeoHeading id="latest">{latestTitle}</SeoHeading>
          <PaperTable papers={papers.slice(0, LATEST)} showSubject showExam caption={latestTitle} variant="article" />
        </section>

        <Faq className="mt-12" items={faq} variant="accordion" />
      </SeoArticle>
    </div>
  )
}
