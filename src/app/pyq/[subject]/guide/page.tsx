import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getSeoCatalogue } from '@/lib/seo/catalogue'
import { pageMetadata } from '@/lib/seo/metadata'
import { collectionPage } from '@/lib/seo/jsonld'
import { listOf, plural, shortName, yearSpan } from '@/lib/seo/names'
import { examFact } from '@/lib/seo/exam-facts'
import { paths } from '@/lib/seo/paths'
import { formatCount } from '@/lib/format'
import { artFor } from '@/lib/art'
import { KIND_NAMES, KIND_ORDER, commonMarks, kindMix, subjectProfile, typical } from '@/lib/seo/guide'
import { JsonLd } from '@/components/seo/JsonLd'
import { PaperTable } from '@/components/seo/PaperTable'
import { Faq, type FaqItem } from '@/components/seo/Faq'
import { ArticleTable, SeoArticle, SeoHeading, SeoIntro } from '@/components/catalogue/SeoArticle'
import { Breadcrumb, SHELL, TitleCard } from '@/components/site/Page'
import { Art } from '@/components/ui/Art'
import { CaretRight } from '@/components/ui/icons'

export const revalidate = 86400

type Params = Promise<{ subject: string }>

/** Built on a subject's first visit, then kept a day: the build does not read every subject's questions. */
export async function generateStaticParams() {
  return []
}

async function load(slug: string) {
  const catalogue = await getSeoCatalogue()
  const node = catalogue.subjectBySlug.get(slug)
  if (!node || node.paperCount === 0) return null
  return { catalogue, node }
}

const LATEST = 8

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = await load((await params).subject)
  if (!data) return { title: 'Subject not found', robots: { index: false } }
  const { subject } = data.node
  const short = shortName(subject)
  return pageMetadata({
    title: `${short} Paper Guide: How IITM BS ${short} Papers Are Set`,
    description: `How IITM BS ${short} papers are set, from ${plural(data.node.paperCount, 'real paper')}, ${yearSpan(
      data.node.years,
    )}: questions, marks, time, question types and negative marking for every exam.`,
    path: `${data.node.base}/guide`,
  })
}

/**
 * A subject's paper guide: what its papers are like, exam by exam, worked out from every paper of it on the site —
 * how many questions, how many marks, how long, which kinds of question, how often a wrong answer costs marks. The
 * numbers first, then what each exam covers, the latest papers and the questions students ask.
 */
export default async function SubjectGuide({ params }: { params: Params }) {
  const data = await load((await params).subject)
  if (!data) notFound()
  const { node } = data
  const { subject } = node
  const short = shortName(subject)
  const path = `${node.base}/guide`
  const papers = node.exams.flatMap((exam) => exam.papers)
  const { byExam, all } = await subjectProfile(papers)
  const art = artFor('subjects', subject.slug)

  const exams = node.exams.map((exam) => {
    const profile = byExam.get(exam.examType.id)
    return {
      exam,
      profile,
      questions: typical(exam.papers.map((paper) => paper.questionCount)),
      marks: typical(exam.papers.map((paper) => Number(paper.totalMarks ?? 0))),
      minutes: typical(exam.papers.map((paper) => paper.durationMinutes ?? 0)),
    }
  })
  const negativeShare = all.questions > 0 ? Math.round((all.negative / all.questions) * 100) : 0
  const latest = [...papers].sort((a, b) => (b.sessionDate ?? '').localeCompare(a.sessionDate ?? '')).slice(0, LATEST)
  const examNames = node.exams.map((exam) => exam.examType.name)

  const faq: FaqItem[] = [
    ...exams.flatMap(({ exam, questions, marks, minutes }) =>
      questions
        ? [
            {
              q: `How many questions are in the IITM BS ${short} ${exam.examType.name}?`,
              a: (
                <>
                  A typical {short} {exam.examType.name} has {plural(questions, 'question')}
                  {marks ? ` for ${marks} marks` : ''}
                  {minutes ? ` in ${minutes} minutes` : ''}, going by its {plural(exam.papers.length, 'paper')} here.{' '}
                  <Link href={exam.path} className="text-accent hover:underline">
                    See every {short} {exam.examType.name} paper
                  </Link>
                  .
                </>
              ),
            },
          ]
        : [],
    ),
    {
      q: `Is there negative marking in IITM BS ${short}?`,
      a: (
        <>
          {all.negative === 0
            ? `None of the ${formatCount(all.questions)} ${short} questions here carries negative marks in its paper, so an unanswered question and a wrong one both score zero.`
            : `${negativeShare}% of the ${formatCount(all.questions)} ${short} questions here carry negative marks in their papers; each paper's mock test marks them that way.`}
        </>
      ),
    },
    {
      q: `What types of questions come in IITM BS ${short}?`,
      a: <>Across every {short} paper here: {kindMix(all)}. Most questions carry {commonMarks(all)}.</>,
    },
  ]

  return (
    <div className={`${SHELL} py-6`}>
      <JsonLd
        data={collectionPage({
          path,
          name: `${short} paper guide`,
          description: `How IITM BS ${subject.name} papers are set, exam by exam.`,
          crumbs: [
            { name: 'Home', path: '/' },
            { name: `${short} PYQ`, path: node.path },
            { name: 'Paper guide', path },
          ],
          items: node.exams.map((exam) => ({ name: `${short} ${exam.examType.name} PYQ`, path: exam.path })),
        })}
      />

      <Breadcrumb crumbs={[{ label: 'Home', href: '/' }, { label: `${short} PYQ`, href: node.path }, { label: 'Paper guide' }]} />
      <TitleCard
        back={node.path}
        icon={art ? <Art src={art} size={48} alt={short} /> : undefined}
        title={`${short} paper guide: how IITM BS ${short} papers are set`}
        subtitle={`${plural(node.paperCount, 'paper')} · ${formatCount(all.questions)} questions · ${yearSpan(node.years)}`}
        share
      />

      {/* The exams, as blocks to open, as on the subject's own page. */}
      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Exams">
        {node.exams.map((exam) => (
          <li key={exam.examType.id}>
            <Link
              href={exam.path}
              className="group flex h-full items-center gap-4 rounded-card border border-rule bg-surface p-5 transition-colors hover:border-rule-strong"
            >
              <Art src={artFor('exams', exam.examType.slug)} size={48} />
              <span className="min-w-0 flex-1 text-card text-ink">{exam.examType.name}</span>
              <CaretRight
                size={18}
                aria-hidden="true"
                className="shrink-0 text-ink-faint transition-transform duration-150 group-hover:translate-x-[3px] group-hover:text-ink"
              />
            </Link>
          </li>
        ))}
      </ul>

      <SeoArticle title={`${short} papers, exam by exam`}>
        <SeoIntro
          lead={
            <p>
              Worked out from <strong>{plural(node.paperCount, `${short} paper`)}</strong> of the IIT Madras BS degree,{' '}
              {yearSpan(node.years)} — {listOf(examNames)} — and their {formatCount(all.questions)} questions: how long each
              exam is, how many marks it carries, which kinds of question it asks and how often a wrong answer costs marks.
              Every paper is on <Link href={node.path}>{short} PYQs</Link>, with its answer key and as a timed mock test.
            </p>
          }
          statsTitle={`${short} papers at a glance`}
          stats={[
            { label: 'Papers', value: formatCount(node.paperCount) },
            { label: 'Questions', value: formatCount(all.questions) },
            { label: 'Exams', value: String(node.exams.length) },
            { label: 'Years', value: yearSpan(node.years) },
            { label: 'Negative marking', value: all.negative === 0 ? 'None in these papers' : `${negativeShare}% of questions` },
          ]}
        />

        <section aria-labelledby="by-exam">
          <SeoHeading id="by-exam">A typical {short} paper, by exam</SeoHeading>
          <ArticleTable
            caption={`A typical ${short} paper, by exam`}
            head={['Exam', 'Papers', 'Questions', 'Marks', 'Time', 'Question types']}
            widths={['20%', '11%', '13%', '11%', '13%', '32%']}
            minWidth="44rem"
            rows={exams.map(({ exam, profile, questions, marks, minutes }) => ({
              key: exam.examType.id,
              cells: [
                <Link key="exam" href={exam.path}>
                  {short} {exam.examType.name}
                </Link>,
                <span key="papers" className="tabular-nums">
                  {exam.papers.length}
                </span>,
                <span key="questions" className="tabular-nums">
                  {questions ?? '—'}
                </span>,
                <span key="marks" className="tabular-nums">
                  {marks ?? '—'}
                </span>,
                <span key="time" className="whitespace-nowrap tabular-nums">
                  {minutes ? `${minutes} min` : '—'}
                </span>,
                profile ? kindMix(profile) : '—',
              ],
            }))}
          />
          <p className="mt-4">The middle value of each exam&rsquo;s papers; a sitting can differ by a question or two.</p>
        </section>

        <section aria-labelledby="kinds">
          <SeoHeading id="kinds">Question types in {short}</SeoHeading>
          <ArticleTable
            caption={`Question types in ${short}`}
            head={['Question type', 'Questions', 'Share']}
            widths={['50%', '25%', '25%']}
            minWidth="26rem"
            rows={KIND_ORDER.filter((kind) => all.kinds[kind] > 0).map((kind) => ({
              key: kind,
              cells: [
                KIND_NAMES[kind],
                <span key="count" className="tabular-nums">
                  {formatCount(all.kinds[kind])}
                </span>,
                <span key="share" className="tabular-nums">
                  {Math.round((all.kinds[kind] / Math.max(all.questions, 1)) * 100)}%
                </span>,
              ],
            }))}
          />
          <p className="mt-4">
            Most {short} questions carry {commonMarks(all)}.{' '}
            {all.negative === 0
              ? 'None carries negative marks in its paper.'
              : `${negativeShare}% carry negative marks in their papers, so a guess can cost marks.`}
          </p>
        </section>

        {exams.some(({ exam }) => examFact(exam.examType.slug)) ? (
          <section aria-labelledby="covers">
            <SeoHeading id="covers">What each {short} exam covers</SeoHeading>
            <ArticleTable
              caption={`What each ${short} exam covers`}
              head={['Exam', 'What it covers']}
              widths={['26%', '74%']}
              minWidth="30rem"
              rows={exams.flatMap(({ exam }) => {
                const fact = examFact(exam.examType.slug)
                return fact
                  ? [
                      {
                        key: exam.examType.id,
                        cells: [
                          <Link key="exam" href={paths.exam(exam.examType.slug)}>
                            {exam.examType.name}
                          </Link>,
                          fact.scope,
                        ],
                      },
                    ]
                  : []
              })}
            />
          </section>
        ) : null}

        <section aria-labelledby="practise">
          <SeoHeading id="practise">How to practise {short}</SeoHeading>
          <ul className="flex list-disc flex-col gap-1.5 pl-6">
            <li>
              Start with the newest papers of the exam you are sitting: <Link href={node.path}>every {short} paper</Link>,
              by exam and year.
            </li>
            <li>Open a paper in learning mode to see each answer and its explanation as you go.</li>
            <li>
              A few days before the exam, take one as a timed <Link href="/mock-test">mock test</Link>: it is marked the
              moment you submit, with the paper&rsquo;s own marks and negative marks.
            </li>
            <li>
              Check your answers against the <Link href="/answer-key">answer keys</Link>, then review the questions you got
              wrong.
            </li>
          </ul>
        </section>

        <section aria-labelledby="latest">
          <SeoHeading id="latest">Latest {short} papers</SeoHeading>
          <PaperTable papers={latest} showExam caption={`Latest ${short} papers`} variant="article" />
        </section>

        <Faq className="mt-12" items={faq} variant="accordion" />
      </SeoArticle>
    </div>
  )
}
