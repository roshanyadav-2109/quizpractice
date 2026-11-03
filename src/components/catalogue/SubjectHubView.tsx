import Link from 'next/link'
import { notFound } from 'next/navigation'
import { titles } from '@/lib/seo/titles'
import { getSeoCatalogue } from '@/lib/seo/catalogue'
import { pageMetadata } from '@/lib/seo/metadata'
import { collectionPage, courseEntity } from '@/lib/seo/jsonld'
import { listOf, plural, shortName, sittingDate, termName, termRange, yearSpan } from '@/lib/seo/names'
import { examFact } from '@/lib/seo/exam-facts'
import { paths } from '@/lib/seo/paths'
import { formatCount } from '@/lib/format'
import { absolute } from '@/lib/seo/site'
import { artFor } from '@/lib/art'
import { getActiveStudents } from '@/lib/queries'
import { JsonLd } from '@/components/seo/JsonLd'
import { PaperTable } from '@/components/seo/PaperTable'
import { Faq, type FaqItem } from '@/components/seo/Faq'
import { ArticleTable, SeoArticle, SeoHeading, SeoIntro } from '@/components/catalogue/SeoArticle'
import { ActiveCount } from '@/components/site/ActiveCount'
import { Breadcrumb, SHELL, TitleCard } from '@/components/site/Page'
import { BranchBreadcrumb } from '@/components/site/BranchBreadcrumb'
import { branchCrumbs, branchWords, inBranch, subjectFrames } from '@/lib/branches'
import { BranchText } from '@/components/site/BranchText'
import { Art } from '@/components/ui/Art'
import { CaretRight } from '@/components/ui/icons'
import { nextExam, soonestFirst } from '@/lib/exam-calendar'
import { ExamCountdown } from '@/components/site/ExamCountdown'

/** How many of a subject's newest papers each exam shows here; the exam's own page lists them all. */
const PER_EXAM = 8

export async function load(slug: string) {
  const catalogue = await getSeoCatalogue()
  const node = catalogue.subjectBySlug.get(slug)
  if (!node || node.paperCount === 0) return null
  return { catalogue, node }
}

/**
 * The same page for a course two branches take, in a branch that is not the course's own (/program/aeronautics/foundation/estc):
 * its own address, written on the server with that branch's name in the title, the breadcrumb, the text and the structured data, so
 * it can be found as that branch's course. The papers, questions and solutions are the course's one set; only the framing differs.
 */
export async function SubjectHubView({ slug, branch }: { slug: string; branch?: { program: string; level: string } }) {
  const data = await load(slug)
  if (!data) notFound()
  const active = await getActiveStudents()
  const { catalogue, node } = data
  let { subject, level, program } = node
  if (branch) {
    const entry = catalogue.programs.find((candidate) => candidate.slug === branch.program || candidate.program.slug === branch.program)
    const levelEntry = entry?.levels.find((candidate) => candidate.level.slug === branch.level)
    if (!entry || !levelEntry) notFound()
    program = entry.program
    level = levelEntry.level
  }
  const pagePath = branch ? paths.branchSubject(branch.program, branch.level, subject.slug) : node.path
  const short = shortName(subject)
  const programNode = catalogue.programs.find((entry) => entry.program.id === program.id)
  const levelNode = programNode?.levels.find((entry) => entry.level.id === level.id)
  const programLabel = program.short_name ?? program.name
  const frames = await subjectFrames(subject.slug)
  const words = branchWords(frames)
  // In a branch's own page the server already wrote that branch; on the course's own page a visitor from another branch sees theirs.
  const inBody = (field: 'label' | 'name' | 'level', fallback: string) => (branch ? <>{fallback}</> : <BranchText subject={subject.slug} words={words} field={field} fallback={fallback} />)

  const allPapers = node.exams.flatMap((exam) => exam.papers)
  const terms = [...new Map(allPapers.flatMap((paper) => (paper.term ? [[paper.term.key, paper.term]] : []))).values()].sort(
    (a, b) => a.order - b.order,
  )
  const updated = allPapers.map((paper) => paper.updatedAt).filter(Boolean).sort().at(-1) ?? null

  const crumbs = [
    { label: 'Home', href: '/' },
    { label: programLabel, href: programNode?.path },
    { label: level.name, href: levelNode?.path },
    { label: `${short} PYQ` },
  ]

  // This subject's next exam day (its own OPPE days), for the countdown; only exams it has papers for.
  const next = nextExam(new Date(), subject.slug, node.exams.map((exam) => exam.examType.slug))
  const nextPath = next ? node.exams.find((exam) => exam.examType.slug === next.exam)?.path : undefined
  // "5 Quiz 1 papers and 3 End Term papers": the noun on every count, or a
  // bare "5 Quiz 1" reads as a garbled number.
  const examCounts = node.exams.map((exam) => plural(exam.papers.length, `${exam.examType.name} paper`))
  // With one exam the list would only repeat the total: say which exam instead.
  const onlyExam = node.exams.length === 1 ? node.exams[0].examType.name : null
  const breakdown = onlyExam
    ? node.paperCount === 1
      ? `a ${onlyExam} paper`
      : `all of them ${onlyExam} papers`
    : listOf(examCounts)
  // Every other name the course goes by, so the page matches however it is typed.
  const aliases = [...new Set([subject.name, ...subject.aliases].map((name) => name.trim()))].filter(
    (name) => name && name.toLowerCase() !== short.toLowerCase(),
  )
  const homeProgram = node.program.short_name ?? node.program.name
  // A branch's page for a course it takes from another opens in its own words, not the home page's: why the course is in this
  // programme, what its papers are and what a student of this programme can do with them.
  const branchLead = branch ? (
    <p>
      {subject.name} is a {level.name} course in the IIT Madras {program.name} programme, taken together with the {homeProgram} programme,
      so {programLabel} students sit the very same papers. This page gathers them for you:{' '}
      <strong className="font-medium text-ink">{plural(node.paperCount, `${short} previous year paper`)}</strong> — {breakdown} — sat{' '}
      {termRange(terms)}, {formatCount(node.questionCount)} questions in all, every one with its solution worked out from the answer key.
      Anyone can read the first questions of each paper; a free Google sign-in opens the complete papers with answers, a learning mode that
      explains as you go, and timed mock tests on a screen that looks like the real exam. If you are preparing {short} for {programLabel}, start
      with the newest paper, and read the{' '}
      <Link href={`${node.base}/guide`} className="text-accent hover:underline">
        {short} paper guide
      </Link>{' '}
      to see how marks, time and question types are set exam by exam.
      {aliases.length > 0 ? (
        <span className="mt-2 block text-ui text-ink-muted">
          Also searched as {aliases.join(', ')}
          {subject.code ? `, or by its course code, ${subject.code}` : ''}.
        </span>
      ) : null}
    </p>
  ) : null

  const lead = (
    <p>
      Quiz Space has <strong className="font-medium text-ink">{plural(node.paperCount, `${short} previous year paper`)}</strong>{' '}
      from the IIT Madras BS {inBody('label', programLabel)} programme — {breakdown} — sat {termRange(terms)}: the whole {short} question
      bank of {formatCount(node.questionCount)} questions, each with its solution from the answer key. Every paper shows
      its first questions to anyone; sign in with Google — it is free — to see whole papers with their answers, practise
      them in learning mode or take them as timed mock tests on a screen laid out like the real exam. How the {short}{' '}
      papers are set — questions, marks, time and question types, exam by exam — is in the{' '}
      <Link href={`${node.base}/guide`} className="text-accent hover:underline">
        {short} paper guide
      </Link>
      .
      {aliases.length > 0 ? (
        <span className="mt-2 block text-ui text-ink-muted">
          Also searched as {aliases.join(', ')}
          {subject.code ? `, or by its course code, ${subject.code}` : ''}.
        </span>
      ) : null}
    </p>
  )

  const siblings = (levelNode?.subjects ?? []).filter((other) => other.subject.id !== subject.id && other.paperCount > 0)
  const latest = node.latest

  const faq: FaqItem[] = [
    {
      q: `Where can I find ${short} previous year question papers?`,
      a: (
        <>
          {node.paperCount === 1
            ? `The one ${subject.name} paper, ${breakdown}, is on this page.`
            : `All ${plural(node.paperCount, `${subject.name} paper`)} are on this page${
                onlyExam ? ` — ${breakdown}` : `, grouped by exam: ${breakdown}`
              }.`}{' '}
          Open any paper to see its first questions, and sign in with Google to read it whole with answers or start
          it as a timed mock test.
        </>
      ),
    },
    {
      q: `Are there ${short} PYQs with solutions?`,
      a: (
        <>
          Yes. Every {short} question has its solution — the correct option or value from IIT Madras&rsquo;s answer
          key — and its explanation where one has been written. It is free with a Google sign-in, which opens whole
          papers with their answers, learning mode, timed mock tests and your saved attempts.
        </>
      ),
    },
    {
      q: `Is there a ${short} answer key?`,
      a: (
        <>
          Yes — the official answer key of every {short} paper is built in: after a Google sign-in, each question marks
          its correct option, or gives the value for a numerical answer.
        </>
      ),
    },
    ...(latest
      ? [
          {
            q: `Which is the latest ${short} paper?`,
            a: (
              <>
                The newest is the{' '}
                <Link href={latest.path} className="text-accent hover:underline">
                  {latest.examType.name} of {sittingDate(latest.sessionDate)}
                </Link>{' '}
                ({termName(latest.term)}). New papers are added after each term&rsquo;s exams.
              </>
            ),
          },
        ]
      : []),
    ...node.exams.slice(0, 3).map((exam) => ({
      q: `How many ${short} ${exam.examType.name} papers are there?`,
      a: (
        <>
          {plural(exam.papers.length, `${exam.examType.name} paper`)} from{' '}
          {yearSpan(exam.papers.flatMap((paper) => (paper.term ? [paper.term.year] : [])))}, with{' '}
          {formatCount(exam.papers.reduce((sum, paper) => sum + paper.questionCount, 0))} questions in all.{' '}
          <Link href={exam.path} className="text-accent hover:underline">
            See every {short} {exam.examType.name} paper
          </Link>
          .
        </>
      ),
    })),
  ]

  const art = artFor('subjects', subject.slug)

  return (
    <div className={`${SHELL} py-6`}>
      <JsonLd
        data={collectionPage({
          path: pagePath,
          name: `${short} previous year question papers`,
          description: `IITM BS ${subject.name} previous year papers with answers.`,
          crumbs: [
            { name: 'Home', path: '/' },
            ...(programNode ? [{ name: programLabel, path: programNode.path }] : []),
            ...(levelNode ? [{ name: level.name, path: levelNode.path }] : []),
            { name: `${short} PYQ`, path: pagePath },
          ],
          items: allPapers.map((paper) => ({
            name: `${short} ${paper.examType.name} ${sittingDate(paper.sessionDate)}${paper.setsInSitting > 1 ? ` Set ${paper.setCode}` : ''}`,
            path: paper.path,
          })),
          about: courseEntity({
            name: subject.name,
            code: subject.code,
            program: program.name,
            level: level.name,
            url: absolute(pagePath),
          }),
          modified: updated,
        })}
      />

      {branch ? <Breadcrumb crumbs={crumbs} /> : <BranchBreadcrumb crumbs={crumbs} alts={branchCrumbs(frames, crumbs.slice(3))} subject={subject.slug} />}
      <TitleCard
        back={levelNode?.path ?? '/subjects'}
        icon={art ? <Art src={art} size={48} alt={short} /> : undefined}
        title={titles.subjectHeading(subject)}
        subtitle={active[subject.id] ? <ActiveCount count={active[subject.id]} /> : undefined}
        share
      />

      {/* This subject's next exam day only, counting down. */}
      {next && nextPath ? (
        <ExamCountdown
          className="mt-6"
          names={next.names}
          day={next.day}
          startsAt={next.startsAt}
          href={branch ? inBranch(nextPath, branch.program) : nextPath}
          linkLabel={`${short} ${next.names[0].replace(/ reattempt$/, '')} PYQs`}
        />
      ) : null}

      {/* The exams, as blocks to open: those coming up first (IITM's calendar). */}
      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Exams">
        {soonestFirst(node.exams, (exam) => exam.examType.slug, subject.slug).map((exam) => (
          <li key={exam.examType.id}>
            <Link
              href={branch ? inBranch(exam.path, branch.program) : exam.path}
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

      <SeoArticle title={`More on ${short} PYQs`}>
        <SeoIntro
          lead={branchLead ?? lead}
          statsTitle={`${short} PYQ at a glance`}
          stats={[
            ...(subject.code ? [{ label: 'Course code', value: subject.code }] : []),
            { label: 'Programme', value: inBody('label', programLabel) },
            { label: 'Level', value: inBody('level', level.name) },
            { label: 'Papers', value: formatCount(node.paperCount) },
            { label: 'Questions', value: formatCount(node.questionCount) },
            { label: 'Terms', value: String(terms.length) },
            ...(latest ? [{ label: 'Latest', value: sittingDate(latest.sessionDate) }] : []),
          ]}
          updated={updated}
        />

        {node.exams.map((exam) => {
          const fact = examFact(exam.examType.slug)
          return (
            <section key={exam.examType.id} id={exam.examType.slug} className="scroll-mt-20" aria-labelledby={`h-${exam.examType.slug}`}>
              <SeoHeading id={`h-${exam.examType.slug}`}>
                {short} {exam.examType.name} PYQ
              </SeoHeading>
              <p className="mb-4">
                {plural(exam.papers.length, `${short} ${exam.examType.name} paper`)} with solutions from{' '}
                {yearSpan(exam.papers.flatMap((paper) => (paper.term ? [paper.term.year] : [])))}.
                {fact ? ` ${fact.scope}` : ''}
              </p>
              <PaperTable
                variant="article"
                papers={exam.papers.slice(0, PER_EXAM)}
                caption={`${short} ${exam.examType.name} papers`}
              />
              <p className="mt-3">
                <Link href={exam.path}>
                  {exam.papers.length > PER_EXAM ? 'See all' : 'All'} {exam.papers.length} {short} {exam.examType.name}{' '}
                  papers →
                </Link>
              </p>
            </section>
          )
        })}

        <section aria-labelledby="solutions">
          <SeoHeading id="solutions">{short} PYQ solutions and answer keys</SeoHeading>
          <p>
            Every {short} question comes with its solution from the official answer key, and its explanation where one
            has been written. Sign in with Google to see them: in learning mode, question by question, or after a timed
            mock test, with every mark explained.
          </p>
        </section>

        <Faq className="mt-12" items={faq} variant="accordion" />

        {siblings.length > 0 ? (
          <section aria-labelledby="related">
            <SeoHeading id="related">More {level.name} subjects</SeoHeading>
            <ArticleTable
              caption={`More ${level.name} subjects`}
              head={['Subject', 'Course', 'Papers']}
              minWidth="30rem"
              rows={siblings.map((other) => ({
                key: other.subject.id,
                cells: [
                  <Link key="subject" href={other.path}>
                    {shortName(other.subject)} PYQ
                  </Link>,
                  other.subject.name,
                  <span key="papers" className="tabular-nums">
                    {other.paperCount}
                  </span>,
                ],
              }))}
            />
          </section>
        ) : null}

        <p className="mt-12 text-ui text-ink-muted">
          {subject.name} is a {inBody('level', level.name)} course of the IIT Madras {inBody('name', program.name)} programme
          {subject.code ? ` (course code ${subject.code})` : ''}. Also see{' '}
          <Link href={paths.exam(node.exams[0]?.examType.slug ?? 'quiz-1')}>
            every {node.exams[0]?.examType.name ?? 'Quiz 1'} paper across subjects
          </Link>
          .
        </p>
      </SeoArticle>
    </div>
  )
}
