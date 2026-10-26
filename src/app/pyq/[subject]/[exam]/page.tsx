import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { titles } from '@/lib/seo/titles'
import { getSeoCatalogue, type PaperEntry } from '@/lib/seo/catalogue'
import { pageMetadata } from '@/lib/seo/metadata'
import { collectionPage, courseEntity } from '@/lib/seo/jsonld'
import { isOppe, listOf, plural, shortName, sittingDate, termName, termRange, yearSpan, listJoin } from '@/lib/seo/names'
import { examFact } from '@/lib/seo/exam-facts'
import { DS_GRADING, OPPE_SERIES, OPPE_TERM, oppeCourse } from '@/lib/seo/oppe-facts'
import { oppePattern } from '@/lib/seo/oppe-pattern'
import { paths } from '@/lib/seo/paths'
import { absolute } from '@/lib/seo/site'
import { formatCount } from '@/lib/format'
import { artFor } from '@/lib/art'
import { getActiveStudents } from '@/lib/queries'
import { JsonLd } from '@/components/seo/JsonLd'
import { PaperTable } from '@/components/seo/PaperTable'
import { Faq, type FaqItem } from '@/components/seo/Faq'
import { ArticleTable, FactTable, SeoArticle, SeoHeading, SeoIntro } from '@/components/catalogue/SeoArticle'
import { SubjectPaperFinder } from '@/components/catalogue/SubjectPaperFinder'
import { toFinderPapers } from '@/components/catalogue/finder-papers'
import { ActiveCount } from '@/components/site/ActiveCount'
import { SHELL, TitleCard } from '@/components/site/Page'
import { BranchBreadcrumb } from '@/components/site/BranchBreadcrumb'
import { branchCrumbs, branchWords, subjectFrames } from '@/lib/branches'
import { BranchText } from '@/components/site/BranchText'
import { Art } from '@/components/ui/Art'
import { buttonClass } from '@/components/ui/primitives'

export const revalidate = 3600

type Params = Promise<{ subject: string; exam: string }>

export async function generateStaticParams() {
  const { subjects } = await getSeoCatalogue()
  return subjects.flatMap((node) => node.exams.map((exam) => ({ subject: node.subject.slug, exam: exam.examType.slug })))
}

async function load(subjectSlug: string, examSlug: string) {
  const catalogue = await getSeoCatalogue()
  const node = catalogue.subjectBySlug.get(subjectSlug)
  const exam = node?.exams.find((entry) => entry.examType.slug === examSlug)
  if (!node || !exam) return null
  return { catalogue, node, exam }
}

function yearsOf(papers: PaperEntry[]): number[] {
  return [...new Set(papers.flatMap((paper) => (paper.term ? [paper.term.year] : [])))].sort((a, b) => b - a)
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { subject: subjectSlug, exam: examSlug } = await params
  const data = await load(subjectSlug, examSlug)
  if (!data) return { title: 'Not found', robots: { index: false } }
  const { node, exam } = data
  const short = shortName(node.subject)
  const count = exam.papers.length
  const span = yearSpan(yearsOf(exam.papers))
  const questions = formatCount(exam.papers.reduce((sum, paper) => sum + paper.questionCount, 0))
  return pageMetadata({
    title: titles.subjectExam(node.subject, exam.examType),
    description: isOppe(exam.examType.slug)
      ? `All ${count} IITM BS ${short} ${exam.examType.name} PYQs, ${span}: ${questions} questions to code and run against the test cases, with video solutions, the OPPE pattern and how it counts. Free.`
      : `All ${count} IITM BS ${short} ${exam.examType.name} PYQs with solutions, ${span}: ${questions} questions with answer keys, plus free ${exam.examType.name} mock tests with a Google sign-in.`,
    path: exam.path,
  })
}

/**
 * One exam of a subject, laid out as the site always had it: the title, the
 * year / term / order / attempted dropdowns and the paper cards. Under that,
 * the reading half — the answer, the papers year by year as tables, related
 * exams, questions answered. One copy for everyone from the CDN; the
 * dropdowns and best scores work in the browser.
 */
export default async function SubjectExamHub({ params }: { params: Params }) {
  const { subject: subjectSlug, exam: examSlug } = await params
  const data = await load(subjectSlug, examSlug)
  if (!data) notFound()
  const active = await getActiveStudents()
  const { catalogue, node, exam } = data
  const { subject, level, program } = node
  const short = shortName(subject)
  // Every other name the course goes by, as on the subject's own page, so this page matches however it is typed.
  const aliases = [...new Set([subject.name, ...subject.aliases].map((name) => name.trim()))].filter(
    (name) => name && name.toLowerCase() !== short.toLowerCase(),
  )
  const examName = exam.examType.name
  const programLabel = program.short_name ?? program.name
  const frames = await subjectFrames(subject.slug)
  const words = branchWords(frames)
  const inBody = (field: 'label' | 'name' | 'level', fallback: string) => <BranchText subject={subject.slug} words={words} field={field} fallback={fallback} />
  const programNode = catalogue.programs.find((entry) => entry.program.id === program.id)
  const levelNode = programNode?.levels.find((entry) => entry.level.id === level.id)
  const fact = examFact(exam.examType.slug)

  const papers = exam.papers
  // An OPPE's own sections: how its papers are made up, and how it counts in the course.
  const oppe = isOppe(exam.examType.slug)
  const pattern = oppe ? await oppePattern(papers) : null
  const course = oppe ? oppeCourse(subject.slug) : null
  const years = yearsOf(papers)
  const terms = [...new Map(papers.flatMap((paper) => (paper.term ? [[paper.term.key, paper.term]] : []))).values()].sort(
    (a, b) => a.order - b.order,
  )
  const questions = papers.reduce((sum, paper) => sum + paper.questionCount, 0)
  const updated = papers.map((paper) => paper.updatedAt).filter(Boolean).sort().at(-1) ?? null
  const latest = papers[0] ?? null

  // Terms sat in several sets get their own page, which the table links to.
  const setsByTerm = new Map<string, number>()
  for (const paper of papers) if (paper.term) setsByTerm.set(paper.term.key, (setsByTerm.get(paper.term.key) ?? 0) + 1)

  const otherExams = node.exams.filter((entry) => entry.examType.id !== exam.examType.id)
  const sameExamElsewhere = (levelNode?.subjects ?? [])
    .filter((other) => other.subject.id !== subject.id)
    .flatMap((other) => {
      const match = other.exams.find((entry) => entry.examType.id === exam.examType.id)
      return match ? [{ node: other, exam: match }] : []
    })

  const crumbs = [
    { label: 'Home', href: '/' },
    { label: programLabel, href: programNode?.path },
    { label: level.name, href: levelNode?.path },
    { label: `${short} PYQ`, href: node.path },
    { label: examName },
  ]

  const faq: FaqItem[] = [
    {
      q: `How many ${short} ${examName} previous year papers are there?`,
      a: (
        <>
          {plural(papers.length, `${short} ${examName} paper`)}, sat {termRange(terms)}, with {formatCount(questions)}{' '}
          questions in all.
          Each is listed above by year.
        </>
      ),
    },
    ...(pattern
      ? [
          {
            q: `What is the ${short} ${examName} pattern?`,
            a: (
              <>
                {pattern.questions ? `A ${short} ${examName} paper has about ${plural(pattern.questions, 'question')}` : `A ${short} ${examName} paper is`}{' '}
                written in {listOf(pattern.languages)}
                {pattern.sections.length > 1
                  ? `, in ${plural(pattern.sections.length, 'section')}: ${listOf(pattern.sections.map((section) => section.name))}`
                  : ''}
                . That is worked out from the {plural(pattern.papers, 'paper')} here, not an official pattern.
              </>
            ),
          },
        ]
      : []),
    ...(course
      ? [
          {
            q: `How does the ${short} OPPE count in the final grade?`,
            a: (
              <>
                {course.detail} This is from IIT Madras&rsquo;s grading document for the {OPPE_TERM} term; it is revised
                from term to term, so check the current one.
              </>
            ),
          },
        ]
      : []),
    ...(fact
      ? [
          {
            q: `What does the ${short} ${examName} cover?`,
            a: (
              <>
                {fact.scope}
              </>
            ),
          },
        ]
      : []),
    ...(latest
      ? [
          {
            q: `Which is the latest ${short} ${examName} paper?`,
            a: (
              <>
                The{' '}
                <Link href={latest.path} className="text-accent hover:underline">
                  {sittingDate(latest.sessionDate)} paper
                </Link>{' '}
                from the {termName(latest.term)}, with {plural(latest.questionCount, 'question')}.
              </>
            ),
          },
        ]
      : []),
    {
      q: `Can I get ${short} ${examName} PYQ PDFs?`,
      a: (
        <>
          Every {short} {examName} paper is here in full, the same question paper with its answer key, to practise online,
          so there is no PDF to hunt for. Each one can also be taken as a timed mock test.
        </>
      ),
    },
    {
      q: `Where are the ${short} ${examName} solutions?`,
      a: (
        <>
          Open any paper above and sign in with Google: every question shows its solution from the official answer
          key, with its explanation where one has been written, in learning mode or after a mock test.
        </>
      ),
    },
    {
      q: `Can I take a ${short} ${examName} mock test?`,
      a: (
        <>
          Yes. Every paper here opens as a timed mock test on a screen laid out like the real IITM exam — the same
          question palette, Save &amp; Next and Mark for Review — and is marked the moment you submit. It is free with a
          Google sign-in, which also keeps your score.
        </>
      ),
    },
  ]

  const art = artFor('subjects', subject.slug)

  return (
    <div className={`${SHELL} py-6`}>
      <JsonLd
        data={collectionPage({
          path: exam.path,
          name: `${short} ${examName} previous year papers`,
          description: `IITM BS ${subject.name} ${examName} previous year question papers with answers.`,
          crumbs: [
            { name: 'Home', path: '/' },
            ...(programNode ? [{ name: programLabel, path: programNode.path }] : []),
            ...(levelNode ? [{ name: level.name, path: levelNode.path }] : []),
            { name: `${short} PYQ`, path: node.path },
            { name: `${short} ${examName}`, path: exam.path },
          ],
          items: papers.map((paper) => ({
            name: `${short} ${examName} ${sittingDate(paper.sessionDate)}${paper.setsInSitting > 1 ? ` Set ${paper.setCode}` : ''}`,
            path: paper.path,
          })),
          about: courseEntity({ name: subject.name, code: subject.code, program: program.name, level: level.name, url: absolute(node.path) }),
          modified: updated,
        })}
      />

      <BranchBreadcrumb crumbs={crumbs} alts={branchCrumbs(frames, crumbs.slice(3))} subject={subject.slug} />
      <TitleCard
        back={node.path}
        icon={art ? <Art src={art} size={48} alt={short} /> : undefined}
        title={titles.subjectExamHeading(subject, exam.examType)}
        subtitle={active[subject.id] ? <ActiveCount count={active[subject.id]} /> : undefined}
        share
      />

      <SubjectPaperFinder papers={toFinderPapers(papers)} />

      <SeoArticle title={`More on ${short} ${examName} PYQs`}>
        <SeoIntro
          lead={
            <p>
              <strong className="font-medium text-ink">{plural(papers.length, `${short} ${examName} paper`)}</strong> from the
              IIT Madras BS {inBody('label', programLabel)} programme, {yearSpan(years)} — {formatCount(questions)} questions, each with its
              solution from the answer key. {fact ? `${fact.scope} ` : ''}Every paper shows its first questions; sign in
              with Google to read it whole with solutions, or take it as a timed {examName} mock test. How {short} papers
              are set, exam by exam, is in the <Link href={`${paths.subject(subject.slug)}/guide`}>{short} paper guide</Link>.
              {aliases.length > 0 ? (
                <span className="mt-2 block text-ui text-ink-muted">
                  Also searched as {aliases.map((name) => `${name} ${examName}`).join(', ')}
                  {subject.code ? `, or by its course code, ${subject.code} ${examName}` : ''}.
                </span>
              ) : null}
            </p>
          }
          statsTitle={`${short} ${examName} PYQ at a glance`}
          stats={[
            { label: 'Subject', value: subject.name },
            ...(subject.code ? [{ label: 'Course code', value: subject.code }] : []),
            { label: 'Papers', value: formatCount(papers.length) },
            { label: 'Questions', value: formatCount(questions) },
            { label: 'Years', value: yearSpan(years) },
            ...(latest ? [{ label: 'Latest', value: sittingDate(latest.sessionDate) }] : []),
          ]}
          updated={updated}
        />

        {years.length > 1 ? (
          <nav aria-label="Years" className="mt-8 flex flex-wrap gap-2">
            {years.map((year) => (
              <a key={year} href={`#y${year}`} className={buttonClass('outline', 'sm')}>
                {year}
              </a>
            ))}
          </nav>
        ) : null}

        {years.map((year) => {
          const inYear = papers.filter((paper) => paper.term?.year === year)
          const multiSetTerms = [...new Map(inYear.flatMap((paper) => (paper.term ? [[paper.term.key, paper.term]] : []))).values()].filter(
            (term) => (setsByTerm.get(term.key) ?? 0) > 1,
          )
          return (
            <section key={year} id={`y${year}`} className="scroll-mt-20" aria-labelledby={`h${year}`}>
              <SeoHeading id={`h${year}`}>
                {short} {examName} {year} papers
              </SeoHeading>
              <PaperTable variant="article" papers={inYear} caption={`${short} ${examName} papers from ${year}`} />
              {inYear.length > 1 ? (
                <p className="mt-3">
                  <Link href={paths.subjectExamYear(subject.slug, exam.examType.slug, year)}>
                    {short} {examName} PYQ {year} →
                  </Link>
                </p>
              ) : null}
              {multiSetTerms.length > 0 ? (
                <p className="mt-3">
                  By term:{' '}
                  {multiSetTerms.map((term, index) => (
                    <span key={term.key}>
                      {listJoin(index, multiSetTerms.length)}
                      <Link href={paths.paper(subject.slug, exam.examType.slug, `${term.season}-${term.year}`)}>
                        {short} {examName} {term.short} ({setsByTerm.get(term.key)} sets)
                      </Link>
                    </span>
                  ))}
                </p>
              ) : null}
            </section>
          )
        })}

        {pattern ? (
          <section aria-labelledby="pattern">
            <SeoHeading id="pattern">
              {short} {examName} pattern
            </SeoHeading>
            <FactTable
              head={['', `A ${short} ${examName} paper`]}
              rows={[
                ...(pattern.questions ? [['Questions', `About ${pattern.questions}`] as [string, string]] : []),
                ...(pattern.marks ? [['Marks', String(pattern.marks)] as [string, string]] : []),
                ['Written in', listOf(pattern.languages)],
                ['Run against test cases', `${formatCount(pattern.runnable)} of ${formatCount(questions)} questions`],
                ...(pattern.hidden > 0 ? [['With hidden test cases too', `${formatCount(pattern.hidden)} of ${formatCount(questions)} questions`] as [string, string]] : []),
              ]}
            />
            {pattern.sections.length > 1 ? (
              <>
                <h3 className="mt-6 mb-2 text-[1.125rem] leading-snug font-bold text-ink">
                  {short} {examName} sections
                </h3>
                <ArticleTable
                  caption={`${short} ${examName} questions by section`}
                  head={['Section', 'Questions', 'Share']}
                  widths={['50%', '25%', '25%']}
                  minWidth="24rem"
                  rows={pattern.sections.map((section) => ({
                    key: section.name,
                    cells: [
                      section.name,
                      <span key="questions" className="tabular-nums">
                        {formatCount(section.questions)}
                      </span>,
                      <span key="share" className="tabular-nums">
                        {Math.round(section.share * 100)}%
                      </span>,
                    ],
                  }))}
                />
              </>
            ) : null}
            <p className="mt-4">
              Worked out from the {plural(pattern.papers, `${short} ${examName} paper`)} here, not an official pattern: a
              term&rsquo;s paper can differ. Every question runs in the editor on the page, nothing to install; how OPPE
              practice works, and the OPPEs of other courses, are on <Link href="/oppe">IITM BS OPPE</Link>.
            </p>
          </section>
        ) : null}

        {course ? (
          <section aria-labelledby="counts">
            <SeoHeading id="counts">How the {short} OPPE counts</SeoHeading>
            <p>{course.detail}</p>
            <p className="mt-4 text-ui text-ink-muted">
              From the{' '}
              <a href={DS_GRADING.url} rel="noopener">
                {DS_GRADING.label}
              </a>{' '}
              (IIT Madras). The weightage is revised from term to term, so check the current document before you plan
              around it.
            </p>
          </section>
        ) : null}

        {pattern ? (
          <section aria-labelledby="practise">
            <SeoHeading id="practise">How to practise the {short} {examName}</SeoHeading>
            <ul className="flex list-disc flex-col gap-1.5 pl-6">
              <li>Solve the papers above newest first, in learning mode, with each question&rsquo;s test cases and video solution.</li>
              <li>Then take one as a timed test, the way the OPPE is sat, and check every answer against the hidden test cases.</li>
              <li>
                Print exactly what a question asks for: the test cases compare your output with the expected output line by
                line.
              </li>
              <li>
                Watch the{' '}
                <a href={OPPE_SERIES} rel="noopener">
                  free OPPE series by Unknown IITians
                </a>{' '}
                on YouTube.
              </li>
            </ul>
          </section>
        ) : null}

        {otherExams.length > 0 || sameExamElsewhere.length > 0 ? (
          <section aria-label="Related papers">
            {otherExams.length > 0 ? (
              <div>
                <SeoHeading>Other {short} exams</SeoHeading>
                <ArticleTable
                  caption={`Other ${short} exams`}
                  head={['Exam', 'Papers']}
                  minWidth="20rem"
                  rows={otherExams.map((entry) => ({
                    key: entry.examType.id,
                    cells: [
                      <Link key="exam" href={entry.path}>
                        {short} {entry.examType.name} PYQ
                      </Link>,
                      <span key="papers" className="tabular-nums">
                        {entry.papers.length}
                      </span>,
                    ],
                  }))}
                />
              </div>
            ) : null}
            {sameExamElsewhere.length > 0 ? (
              <div>
                <SeoHeading>
                  {examName} papers for other {level.name} subjects
                </SeoHeading>
                <ArticleTable
                  caption={`${examName} papers for other ${level.name} subjects`}
                  head={['Subject', 'Course', 'Papers']}
                  minWidth="30rem"
                  rows={sameExamElsewhere.map(({ node: other, exam: entry }) => ({
                    key: other.subject.id,
                    cells: [
                      <Link key="subject" href={entry.path}>
                        {shortName(other.subject)} {examName} PYQ
                      </Link>,
                      other.subject.name,
                      <span key="papers" className="tabular-nums">
                        {entry.papers.length}
                      </span>,
                    ],
                  }))}
                />
              </div>
            ) : null}
          </section>
        ) : null}

        <Faq className="mt-12" items={faq} variant="accordion" />

        <p className="mt-12 text-ui text-ink-muted">
          {listOf([subject.name, subject.code ?? ''].filter(Boolean))} — {inBody('level', level.name)}, IIT Madras {inBody('name', program.name)}.{' '}
          <Link href={paths.exam(exam.examType.slug)}>Every {examName} paper, all subjects</Link>.
          {oppe ? (
            <>
              {' '}
              <Link href="/oppe">Every OPPE course</Link>.
            </>
          ) : null}
        </p>
      </SeoArticle>
    </div>
  )
}
