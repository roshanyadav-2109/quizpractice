import Link from 'next/link'
import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/seo/metadata'
import { formatCount } from '@/lib/format'
import { shortName, yearSpan } from '@/lib/seo/names'
import { examFact } from '@/lib/seo/exam-facts'
import { ArticleTable, SeoHeading } from '@/components/catalogue/SeoArticle'
import { IntentHub, intentData } from '@/components/catalogue/IntentHub'

export const revalidate = 3600

const PATH = '/quiz-practice'
/** The exams this page is about, in the order of a term. */
const QUIZZES = ['quiz-1', 'quiz-2', 'end-term']

export async function generateMetadata(): Promise<Metadata> {
  const { papers, subjects, years } = await intentData()
  return pageMetadata({
    title: 'IITM BS Quiz Practice: Quiz 1, Quiz 2 & End Term PYQs',
    description: `IITM BS quiz practice with ${formatCount(papers.length)} previous year papers: Quiz 1, Quiz 2 and End Term for ${subjects} subjects, ${yearSpan(
      years,
    )}, with answer keys and timed mock tests.`,
    path: PATH,
  })
}

/** "IITM BS quiz practice": a term's Quiz 1, Quiz 2 and End Term, subject by subject. */
export default async function QuizPracticePage() {
  const data = await intentData()
  const { catalogue, papers, subjects, years } = data
  const quizzes = QUIZZES.flatMap((slug) => {
    const exam = data.exams.find((entry) => entry.slug === slug)
    return exam ? [exam] : []
  })

  // Every subject that sits a quiz, with its own page for each.
  const rows = catalogue.subjects
    .map((node) => ({
      node,
      exams: quizzes.map((quiz) => node.exams.find((entry) => entry.examType.slug === quiz.slug) ?? null),
    }))
    .filter((row) => row.exams.some(Boolean))
    .sort((a, b) => shortName(a.node.subject).localeCompare(shortName(b.node.subject)))

  return (
    <IntentHub
      data={data}
      path={PATH}
      crumb="Quiz practice"
      heading="IITM BS quiz practice with previous year papers"
      subtitle={`Quiz 1 · Quiz 2 · End Term · ${subjects} subjects · ${yearSpan(years)}`}
      article="More on IITM BS quiz practice"
      lead={
        <p>
          <strong>Practise every IITM BS quiz with the real papers.</strong> Each term of the IIT Madras BS degree has a Quiz
          1, a Quiz 2 and an End Term for every course, and Quiz Space has {formatCount(papers.length)} of those previous year
          papers, {yearSpan(years)}, every question with its answer key. Practise them question by question in learning
          mode, or take one as a timed <Link href="/mock-test">mock test</Link>.
        </p>
      }
      statsTitle="IITM BS quiz practice at a glance"
      examColumn="Quiz practice"
      examLink={(exam) => `${exam.name} practice`}
      latestTitle="Latest papers to practise"
      faq={[
        {
          q: 'How do I practise for IITM BS quizzes?',
          a: (
            <>
              With the previous year papers of the same quiz: each covers the same weeks of the course in the same format.
              Open a subject&rsquo;s Quiz 1, Quiz 2 or End Term page below, practise its papers question by question, then
              take one as a timed mock test a few days before the exam.
            </>
          ),
        },
        ...quizzes.flatMap((quiz) => {
          const fact = examFact(quiz.slug)
          return fact ? [{ q: `What does the IITM BS ${quiz.name} cover?`, a: <>{fact.scope}</> }] : []
        }),
        {
          q: 'Can I get IITM BS quiz PYQs as PDFs?',
          a: (
            <>
              Every paper is here in full, the same question paper, with its answer key, ready to practise online, so there
              is no PDF to hunt for. The first questions of each paper are open to everyone; the whole paper needs a free
              Google sign-in.
            </>
          ),
        },
      ]}
    >
      <section aria-labelledby="by-subject">
        <SeoHeading id="by-subject">Quiz practice by subject</SeoHeading>
        <p className="mb-4">Each subject&rsquo;s papers for each quiz, on their own page:</p>
        <ArticleTable
          caption="IITM BS quiz practice by subject"
          head={['Subject', ...quizzes.map((quiz) => quiz.name)]}
          widths={['31%', ...quizzes.map(() => `${Math.floor(69 / Math.max(quizzes.length, 1))}%`)]}
          minWidth="34rem"
          rows={rows.map(({ node, exams }) => ({
            key: node.subject.id,
            cells: [
              <Link key="subject" href={node.path}>
                {shortName(node.subject)}
              </Link>,
              ...exams.map((exam, index) =>
                exam ? (
                  <Link key={quizzes[index].slug} href={exam.path}>
                    {exam.papers.length} {exam.papers.length === 1 ? 'paper' : 'papers'}
                    <span className="sr-only">
                      {' '}
                      — {shortName(node.subject)} {quizzes[index].name} PYQ
                    </span>
                  </Link>
                ) : (
                  <span key={quizzes[index].slug} className="text-ink-faint">
                    —
                  </span>
                ),
              ),
            ],
          }))}
        />
      </section>
    </IntentHub>
  )
}
