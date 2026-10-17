import Link from 'next/link'
import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/seo/metadata'
import { formatCount } from '@/lib/format'
import { yearSpan } from '@/lib/seo/names'
import { ArticleTable, SeoHeading } from '@/components/catalogue/SeoArticle'
import { IntentHub, intentData } from '@/components/catalogue/IntentHub'

export const revalidate = 3600

const PATH = '/mock-test'

export async function generateMetadata(): Promise<Metadata> {
  const { papers, subjects, years } = await intentData()
  return pageMetadata({
    title: 'IITM BS Mock Tests: Free Timed Tests from PYQs',
    description: `Free IITM BS mock tests from ${formatCount(papers.length)} real previous year papers, ${subjects} subjects, ${yearSpan(
      years,
    )}: timed like the real exam, marked the moment you submit.`,
    path: PATH,
  })
}

/** "IITM BS mock test": every real paper, taken as a timed test on a screen laid out like the exam. */
export default async function MockTestPage() {
  const data = await intentData()
  const { papers, subjects, years } = data

  return (
    <IntentHub
      data={data}
      path={PATH}
      crumb="Mock tests"
      heading="IITM BS mock tests from real previous year papers"
      subtitle={`${formatCount(papers.length)} papers · ${subjects} subjects · ${yearSpan(years)}`}
      article="More on IITM BS mock tests"
      lead={
        <p>
          <strong>Every paper on Quiz Space is a free IITM BS mock test.</strong> {formatCount(papers.length)} real previous
          year papers of the IIT Madras BS degree, {yearSpan(years)}, across {subjects} subjects, each one taken as a timed
          test on a screen laid out like the real exam and marked the moment you submit. Pick an exam below, or open any
          paper above and choose <em>Mock test</em>.
        </p>
      }
      statsTitle="IITM BS mock tests at a glance"
      examColumn="Mock tests"
      examLink={(exam) => `${exam.name} mock tests`}
      latestTitle="Latest papers to take as a mock test"
      faq={[
        {
          q: 'Are there free IITM BS mock tests?',
          a: (
            <>
              Yes. Every one of the {formatCount(papers.length)} papers on Quiz Space can be taken as a timed mock test, free,
              with a Google sign-in. The tests are the real previous year papers, not made-up questions.
            </>
          ),
        },
        {
          q: 'How is a mock test marked?',
          a: (
            <>
              The moment you submit, against the paper&rsquo;s answer key, with the paper&rsquo;s own marks and negative marks.
              You then get a question-by-question analysis, and your attempt is saved so you can review it later.
            </>
          ),
        },
        {
          q: 'Is the mock test screen like the real IITM exam?',
          a: (
            <>
              It is laid out like it: the question palette, Save &amp; Next, Mark for Review, Clear Response, the timer, and
              the on-screen scientific calculator of computer-based exams.
            </>
          ),
        },
        {
          q: 'Which exams have mock tests?',
          a: (
            <>
              {data.exams.map((exam) => exam.name).join(', ')}. Every subject&rsquo;s papers for each exam are listed on that
              exam&rsquo;s page.
            </>
          ),
        },
      ]}
    >
      <section aria-labelledby="how">
        <SeoHeading id="how">How a mock test works</SeoHeading>
        <ArticleTable
          caption="How a mock test works"
          head={['Step', 'What happens']}
          widths={['30%', '70%']}
          minWidth="30rem"
          rows={[
            ['Choose a paper', 'Any real IITM BS paper: by exam, subject or year, from the list above.'],
            ['Start the timer', 'The paper’s own time limit, with the question palette, Save & Next, Mark for Review and Clear Response.'],
            ['Use the calculator', 'The on-screen scientific calculator of computer-based exams, in every paper.'],
            ['Submit', 'Marked at once against the answer key, with the paper’s marks and negative marks.'],
            ['Review', 'A question-by-question analysis, the correct answers and explanations, and your saved attempt.'],
          ].map(([step, what]) => ({ key: step, cells: [step, what] }))}
        />
        <p className="mt-4">
          Prefer to go question by question first? Every paper also opens in learning mode, with each answer and its
          explanation. <Link href="/quiz-practice">IITM BS quiz practice</Link> and{' '}
          <Link href="/answer-key">answer keys</Link> start there.
        </p>
      </section>
    </IntentHub>
  )
}
