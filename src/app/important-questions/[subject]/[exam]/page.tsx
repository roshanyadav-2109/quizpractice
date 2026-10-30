import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getImportantReader, importantPaths, importantTitles } from '@/lib/important'
import { pageMetadata } from '@/lib/seo/metadata'
import { paths } from '@/lib/seo/paths'
import { shortName } from '@/lib/seo/names'
import { titleText } from '@/lib/seo/question-view'
import { leadIn } from '@/lib/access'
import { artFor } from '@/lib/art'
import { PaperQuestion } from '@/components/seo/PaperQuestion'
import { PaperLock } from '@/components/seo/PaperLock'
import { SHELL, TitleCard } from '@/components/site/Page'
import { BranchBreadcrumb } from '@/components/site/BranchBreadcrumb'
import { branchCrumbs, subjectFrames } from '@/lib/branches'
import { Art } from '@/components/ui/Art'
import { buttonClass } from '@/components/ui/primitives'

/** Rendered once, served to everyone from the CDN, refreshed within the hour. */
export const revalidate = 3600

type Params = Promise<{ subject: string; exam: string }>

/** A question's title for the list of locked questions: formulas written as TeX are shortened to something readable. */
function readable(text: string): string {
  return text
    .replace(/\\begin\{[a-z]*matrix\}[\s\S]*?\\end\{[a-z]*matrix\}/g, '(matrix)')
    .replace(/\\(?:dfrac|frac)\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\(?:le|leq)\b/g, '<=')
    .replace(/\\(?:ge|geq)\b/g, '>=')
    .replace(/\b(?:aligned|array)\b/g, '')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/\\/g, ', ')
    .replace(/&=?/g, (m) => (m === '&=' ? '=' : ' '))
    .replace(/[{}^]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

async function load(params: Params) {
  const { subject, exam } = await params
  return getImportantReader(subject, exam)
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = await load(params)
  if (!data) return { title: 'Exam not found', robots: { index: false } }
  const short = shortName(data.subject)
  return pageMetadata({
    title: `${short} ${data.entry.examName} Important Questions with Solutions`,
    description: `${data.entry.questions} important questions for the IITM BS ${data.subject.name} ${data.entry.examName}, covering every kind of question asked since 2023, with worked solutions.`,
    path: importantPaths.exam(data.subject.slug, data.entry.exam),
  })
}

export default async function ImportantReader({ params }: { params: Params }) {
  const data = await load(params)
  if (!data) notFound()
  const { subject, entry, questions } = data
  const short = shortName(subject)
  const art = artFor('subjects', subject.slug)
  const frames = await subjectFrames(subject.slug)
  const alts = branchCrumbs(frames, [{ label: `${short} important questions`, href: importantPaths.hub(subject.slug) }, { label: entry.examName }])

  // What anyone sees of the list: its first questions, without their answers. The rest, and every solution, open after a sign-in.
  const preview = leadIn(questions)
  const open = new Set(preview.map((question) => question.number))

  return (
    <div className={`${SHELL} py-6 max-lg:pb-24`}>
      <BranchBreadcrumb
        crumbs={frames.length ? alts[frames[0].slug] : [{ label: 'Home', href: '/' }, { label: 'Important questions', href: importantPaths.index }, { label: short, href: importantPaths.hub(subject.slug) }, { label: entry.examName }]}
        alts={alts}
        subject={subject.slug}
      />
      <TitleCard
        back={importantPaths.hub(subject.slug)}
        icon={art ? <Art src={art} size={48} alt={short} /> : undefined}
        title={importantTitles.examHeading(subject, entry.examName)}
        share
      />

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <aside className="hidden rounded-card border border-rule bg-surface lg:sticky lg:top-20 lg:order-last lg:block">
          <div className="p-4">
            <Link href={paths.practice(entry.setId, 'learning')} prefetch={false} className={buttonClass('primary', 'lg', 'w-full justify-center')}>
              Start practising
            </Link>
          </div>

          <div className="hidden border-t border-rule p-4 lg:block">
            <h2 className="text-ui font-medium text-ink">Questions</h2>
            <ol className="mt-3 grid grid-cols-7 gap-1.5">
              {questions.map((question) => (
                <li key={question.id}>
                  <a
                    href={open.has(question.number) ? `#q${question.number}` : '#paper-locked'}
                    className={`flex h-8 items-center justify-center rounded-md text-meta tabular-nums transition-colors ${
                      open.has(question.number)
                        ? 'border border-ink bg-surface text-ink hover:bg-ink hover:text-surface'
                        : 'bg-surface-2 text-ink-faint hover:bg-surface-3 hover:text-ink'
                    }`}
                  >
                    {question.number}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col gap-4">
          <p className="text-ui leading-relaxed text-ink-muted">
            {entry.questions} questions to practise before the {subject.name} {entry.examName}, covering every kind of question the exam has asked since 2023. Practise them in learning mode: each question has a worked solution.
          </p>
          {preview.map((question) => (
            <PaperQuestion key={question.id} question={question} copies={[]} hideMarks />
          ))}
          <PaperLock
            unit="list"
            setId={entry.setId}
            shown={preview.length}
            total={questions.length}
            locked={questions
              .filter((question) => !open.has(question.number))
              .map((question) => ({ number: question.number, title: readable(titleText(question, 140)).slice(0, 90), marks: null }))}
          />

        </div>
      </div>

      {/* On a phone the button stays at the bottom of the screen, not of the page. */}
      <div
        className="fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-surface px-4 pt-3 lg:hidden"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}
      >
        <Link href={paths.practice(entry.setId, 'learning')} prefetch={false} className={buttonClass('primary', 'lg', 'w-full justify-center')}>
          Start practising
        </Link>
      </div>
    </div>
  )
}
