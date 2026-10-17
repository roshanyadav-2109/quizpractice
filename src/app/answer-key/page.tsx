import Link from 'next/link'
import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/seo/metadata'
import { formatCount } from '@/lib/format'
import { yearSpan } from '@/lib/seo/names'
import { ArticleTable, SeoHeading } from '@/components/catalogue/SeoArticle'
import { IntentHub, intentData } from '@/components/catalogue/IntentHub'

export const revalidate = 3600

const PATH = '/answer-key'

export async function generateMetadata(): Promise<Metadata> {
  const { papers, questions, years } = await intentData()
  return pageMetadata({
    title: 'IITM BS Answer Keys for Every PYQ, with Solutions',
    description: `IITM BS answer keys for ${formatCount(papers.length)} previous year papers, ${yearSpan(years)}: ${formatCount(
      questions,
    )} questions with the correct answer and explanations, by exam and subject.`,
    path: PATH,
  })
}

/** "IITM BS answer key": every paper's answers, where they come from, and how to see them. */
export default async function AnswerKeyPage() {
  const data = await intentData()
  const { papers, questions, years } = data

  return (
    <IntentHub
      data={data}
      path={PATH}
      crumb="Answer keys"
      heading="IITM BS answer keys and solutions for every PYQ"
      subtitle={`${formatCount(papers.length)} papers · ${formatCount(questions)} questions · ${yearSpan(years)}`}
      article="More on IITM BS answer keys"
      lead={
        <p>
          <strong>Every question on Quiz Space has its answer key.</strong> {formatCount(questions)} questions from{' '}
          {formatCount(papers.length)} IITM BS previous year papers, {yearSpan(years)}, each with its correct answer and,
          where one has been written, an explanation. Pick an exam below, or open any paper above in learning mode to see each
          answer as you go.
        </p>
      }
      statsTitle="IITM BS answer keys at a glance"
      examColumn="Answer keys"
      examLink={(exam) => `${exam.name} answer keys`}
      latestTitle="Latest papers with answer keys"
      faq={[
        {
          q: 'Where can I find the IITM BS answer key?',
          a: (
            <>
              On every paper of Quiz Space: open a paper in learning mode and each question shows its correct answer and
              explanation, or take it as a <Link href="/mock-test">mock test</Link> and see them all when it is marked. The
              first questions of each paper are open to everyone; the whole paper needs a free Google sign-in.
            </>
          ),
        },
        {
          q: 'Where do the answer keys come from?',
          a: (
            <>
              From the papers IIT Madras releases to students after each exam, which show the correct options. They are
              read from the papers themselves, not retyped, and any reported mistake is checked and corrected.
            </>
          ),
        },
        {
          q: 'Can I get IITM BS PYQ PDFs with answer keys?',
          a: (
            <>
              Every paper is here in full, the same question paper with its answer key, to practise online, so you do not
              need a PDF. Each one can also be taken as a timed mock test.
            </>
          ),
        },
        {
          q: 'Are there IITM BS PYQs with solutions?',
          a: (
            <>
              Yes: every question has its solution, the correct option or value, and its explanation where one has been
              written. Many papers also have video solutions.
            </>
          ),
        },
      ]}
    >
      <section aria-labelledby="what">
        <SeoHeading id="what">What each answer key shows</SeoHeading>
        <ArticleTable
          caption="What each answer key shows"
          head={['Question type', 'Its answer']}
          widths={['34%', '66%']}
          minWidth="30rem"
          rows={[
            ['Single choice (MCQ)', 'The one correct option.'],
            ['Multiple choice (MSQ)', 'Every correct option, all of which must be chosen.'],
            ['Numerical', 'The correct value, and the range accepted where the paper allows one.'],
            ['Programming (OPPE)', 'The test cases a solution must pass.'],
          ].map(([type, answer]) => ({ key: type, cells: [type, answer] }))}
        />
        <p className="mt-4">
          Looking for IITM BS PYQ PDFs? Every paper here is the full question paper with its answer key, ready to practise
          online: see <Link href="/quiz-practice">quiz practice</Link> by subject, or{' '}
          <Link href="/papers">all question papers</Link>, newest first.
        </p>
      </section>
    </IntentHub>
  )
}
