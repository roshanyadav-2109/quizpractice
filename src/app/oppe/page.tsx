import Link from 'next/link'
import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/seo/metadata'
import { formatCount } from '@/lib/format'
import { isOppe, listOf, plural, shortName, yearSpan } from '@/lib/seo/names'
import { examFact } from '@/lib/seo/exam-facts'
import { DS_GRADING, OPPE_CHECKED, OPPE_COURSES, OPPE_RULES, OPPE_SERIES } from '@/lib/seo/oppe-facts'
import { oppePattern } from '@/lib/seo/oppe-pattern'
import { yearsOf } from '@/components/catalogue/browser-data'
import { ArticleTable, SeoHeading } from '@/components/catalogue/SeoArticle'
import { IntentHub, intentData, type IntentData } from '@/components/catalogue/IntentHub'

export const revalidate = 3600

const PATH = '/oppe'

/** The intent hub's figures, for the OPPE papers only: OPPE 1 and OPPE 2, every course that has them. */
async function oppeData(): Promise<IntentData> {
  const all = await intentData()
  const papers = all.papers.filter((paper) => isOppe(paper.examType.slug))
  return {
    ...all,
    papers,
    exams: all.exams.filter((exam) => isOppe(exam.slug)),
    years: yearsOf(papers),
    questions: papers.reduce((sum, paper) => sum + paper.questionCount, 0),
    subjects: new Set(papers.map((paper) => paper.subject.id)).size,
    updated: papers.map((paper) => paper.updatedAt).filter(Boolean).sort().at(-1) ?? null,
  }
}

/** Every course with OPPE papers, in the catalogue's order, with what its papers are written in. */
async function oppeCourses(data: IntentData) {
  const nodes = data.catalogue.subjects.filter((node) => node.exams.some((exam) => isOppe(exam.examType.slug)))
  return Promise.all(
    nodes.map(async (node) => {
      const exams = node.exams.filter((exam) => isOppe(exam.examType.slug))
      const papers = exams.flatMap((exam) => exam.papers)
      return { node, exams, papers, pattern: await oppePattern(papers) }
    }),
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const data = await oppeData()
  const courses = await oppeCourses(data)
  return pageMetadata({
    title: 'IITM BS OPPE PYQs with Video Solutions & Mock Tests',
    description: `Every IITM BS OPPE PYQ: ${formatCount(data.papers.length)} real ${listOf(
      data.exams.map((exam) => exam.name),
    )} papers for ${listOf(courses.map(({ node }) => shortName(node.subject)))}, ${yearSpan(
      data.years,
    )}. Write your code on the page, run it against the test cases and watch the video solutions, free.`,
    path: PATH,
  })
}

/** "IITM BS OPPE": every OPPE paper of every course, to code, run and check on the page, and what the OPPE is. */
export default async function OppePage() {
  const data = await oppeData()
  const courses = await oppeCourses(data)
  const { papers, exams, years } = data
  const fact = examFact('oppe')
  const names = listOf(courses.map(({ node }) => shortName(node.subject)))
  const languages = [...new Set(courses.flatMap(({ pattern }) => pattern.languages))]
  // "Python, SQL, Java or Bash": a paper is written in one of them.
  const anyLanguage = listOf(languages).replace(/ and ([^,]*)$/, ' or $1')
  // Where each course with an OPPE leads: its OPPE papers, else its own page, else nowhere (a course not on Quiz Space).
  const courseHref = (slug: string | null) => {
    const node = slug ? data.catalogue.subjectBySlug.get(slug) : undefined
    return node ? (node.exams.find((exam) => isOppe(exam.examType.slug))?.path ?? node.path) : null
  }

  return (
    <IntentHub
      data={data}
      path={PATH}
      crumb="OPPE"
      heading="IITM BS OPPE previous year papers to code and run"
      subtitle={`${formatCount(papers.length)} papers · ${plural(courses.length, 'course')} · ${yearSpan(years)}`}
      article="More on the IITM BS OPPE"
      paged={false}
      lead={
        <p>
          <strong>Every IITM BS OPPE paper on Quiz Space, free.</strong> The OPPE, the Online Proctored Programming Exam of
          the IIT Madras BS degree, is the exam where you write and run code instead of choosing options. Here are{' '}
          {formatCount(papers.length)} real OPPE previous year papers, {yearSpan(years)}, for {names}: each question opens in
          a code editor on the page, runs against the paper&rsquo;s test cases and has its video solution. Pick a course
          below, or open any paper above.
        </p>
      }
      statsTitle="IITM BS OPPE PYQs at a glance"
      examColumn="OPPE PYQs"
      examLink={(exam) => `${exam.name} PYQs, every course`}
      latestTitle="Latest OPPE papers"
      faq={[
        {
          q: 'What is OPPE in the IITM BS?',
          a: <>{OPPE_RULES.what}</>,
        },
        {
          q: 'Which IITM BS courses have an OPPE?',
          a: (
            <>
              {OPPE_RULES.courses} Quiz Space has past OPPE papers for {names}, listed above by course.
            </>
          ),
        },
        {
          q: 'Is the OPPE online or at an exam centre?',
          a: <>{OPPE_RULES.where}</>,
        },
        {
          q: 'When is the OPPE?',
          a: <>{OPPE_RULES.when}</>,
        },
        {
          q: 'Where can I find IITM BS OPPE previous year questions?',
          a: (
            <>
              Here: {plural(papers.length, 'OPPE paper')} with {formatCount(data.questions)} questions, for {names}, with
              video solutions. The first questions of every paper are open to everyone; a free Google sign-in opens the
              whole paper with its test cases and solutions.
            </>
          ),
        },
        {
          q: 'Can I practise OPPE questions online for free?',
          a: (
            <>
              Yes. Every question opens in a code editor on the page, in {anyLanguage}, with nothing to install: run
              your code against the question&rsquo;s test cases and see where your output differs. It is free with a Google
              sign-in.
            </>
          ),
        },
        {
          q: 'Do OPPE questions have video solutions?',
          a: (
            <>
              Yes. Every OPPE question here has a video solution, free to watch with a Google sign-in. Unknown IITians also
              has a{' '}
              <a href={OPPE_SERIES} rel="noopener">
                free OPPE series on YouTube
              </a>
              .
            </>
          ),
        },
        {
          q: 'Are there OPPE mock tests?',
          a: (
            <>
              Yes. Every OPPE paper here can be taken as a timed test with the paper&rsquo;s own time limit, and your attempt
              is saved so you can review it later.
            </>
          ),
        },
        {
          q: 'How is the OPPE marked?',
          a: <>{OPPE_RULES.marking}</>,
        },
        {
          q: 'Are OPPE PYQ PDFs available?',
          a: (
            <>
              Every OPPE paper is here in full, to code and run online, so there is no PDF to hunt for. Each course&rsquo;s
              page lists its papers term by term.
            </>
          ),
        },
      ]}
    >
      <section aria-labelledby="courses">
        <SeoHeading id="courses">OPPE PYQs by course</SeoHeading>
        <ArticleTable
          caption="OPPE PYQs by course"
          head={['Course', ...exams.map((exam) => exam.name), 'Questions', 'Written in']}
          minWidth="36rem"
          rows={courses.map(({ node, exams: own, papers: list, pattern }) => ({
            key: node.subject.id,
            cells: [
              node.subject.name,
              ...exams.map((exam) => {
                const entry = own.find((item) => item.examType.slug === exam.slug)
                return entry ? (
                  <Link key={exam.slug} href={entry.path}>
                    {shortName(node.subject)} {exam.name} PYQ ({entry.papers.length})
                  </Link>
                ) : (
                  <span key={exam.slug}>—</span>
                )
              }),
              <span key="questions" className="tabular-nums">
                {formatCount(list.reduce((sum, paper) => sum + paper.questionCount, 0))}
              </span>,
              listOf(pattern.languages),
            ],
          }))}
        />
        <p className="mt-4">
          Each course&rsquo;s page lists its OPPE papers term by term, with how its OPPE is set out: the sections its
          questions come in, a paper&rsquo;s size, and how the OPPE counts in that course.
        </p>
      </section>

      {fact ? (
        <section aria-labelledby="about-oppe">
          <SeoHeading id="about-oppe">What the OPPE is</SeoHeading>
          <p>{fact.about}</p>
          <h3 className="mt-6 mb-2 text-[1.125rem] leading-snug font-bold text-ink">Exam format</h3>
          <ul className="flex list-disc flex-col gap-1.5 pl-6">
            {fact.format.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="mt-4 text-ui text-ink-muted">
            From IIT Madras&rsquo;s own documents, checked {OPPE_CHECKED}:{' '}
            {fact.sources.map((source, index) => (
              <span key={source.url}>
                {index > 0 ? ', ' : ''}
                <a href={source.url} rel="noopener">
                  {source.label}
                </a>
              </span>
            ))}
            . The rules change from term to term; the course page on the IIT Madras site has the current ones.
          </p>
        </section>
      ) : null}

      <section aria-labelledby="counts">
        <SeoHeading id="counts">How the OPPE counts, course by course</SeoHeading>
        <ArticleTable
          caption="How the OPPE counts in each Data Science course"
          head={['Course', 'OPPE', 'In the final score']}
          widths={['26%', '22%', '52%']}
          minWidth="40rem"
          rows={OPPE_COURSES.map((course) => {
            const href = courseHref(course.slug)
            return {
              key: course.name,
              cells: [
                href ? (
                  <Link key="course" href={href}>
                    {course.name}
                  </Link>
                ) : (
                  course.name
                ),
                course.exams,
                course.grading,
              ],
            }
          })}
        />
        <p className="mt-4">
          PE1 and PE2 (or OPPE1 and OPPE2) are the OPPE scores, Qz1 and Qz2 the quizzes, F the end term and GAA the graded
          assignments. What each course needs for a grade, and who may sit its OPPE, is on its OPPE page.
        </p>
        <p className="mt-3 text-ui text-ink-muted">
          From the{' '}
          <a href={DS_GRADING.url} rel="noopener">
            {DS_GRADING.label}
          </a>{' '}
          (IIT Madras). The weightage is revised from term to term, so check the current document before you plan around
          it.
        </p>
      </section>

      <section aria-labelledby="practice">
        <SeoHeading id="practice">How OPPE practice works on Quiz Space</SeoHeading>
        <ArticleTable
          caption="How OPPE practice works"
          head={['Step', 'What happens']}
          widths={['30%', '70%']}
          minWidth="30rem"
          rows={[
            ['Choose a paper', 'Any real OPPE paper, by course and exam, from the list above.'],
            ['Write your code', `In the editor on the page, in the paper’s language — ${anyLanguage} — with nothing to install.`],
            ['Run it', 'Against the question’s test cases, your output beside the expected output.'],
            ['Check it', 'Against the hidden test cases too, where the paper has them, before you move on.'],
            ['Watch the solution', 'The video solution of every question, and its written solution, once you have tried it.'],
            ['Time it', 'Take the whole paper as a timed test, with the paper’s own time limit.'],
          ].map(([step, what]) => ({ key: step, cells: [step, what] }))}
        />
      </section>

      <section aria-labelledby="prepare">
        <SeoHeading id="prepare">How to prepare for the OPPE</SeoHeading>
        <ul className="flex list-disc flex-col gap-1.5 pl-6">
          <li>
            Solve your course&rsquo;s past OPPE papers, newest first: the same sections come back term after term, as each
            course&rsquo;s page shows.
          </li>
          <li>Take at least one paper as a timed test, at the real paper&rsquo;s length, so the time limit holds no surprise.</li>
          <li>
            Print exactly what a question asks for: test cases compare what your program prints with the expected output
            line by line, so an extra word, a missing space between values or a wrong order fails the test.
          </li>
          <li>Run every answer against the hidden test cases as well: they catch the edge cases the visible ones do not.</li>
          <li>{OPPE_RULES.prepare}</li>
          <li>
            Watch the{' '}
            <a href={OPPE_SERIES} rel="noopener">
              free OPPE series by Unknown IITians
            </a>{' '}
            on YouTube, worked through question by question.
          </li>
        </ul>
      </section>
    </IntentHub>
  )
}
