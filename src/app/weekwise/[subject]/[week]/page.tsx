import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getWeekReader, weekFromParam, weekwisePaths, weekwiseTitles } from '@/lib/weekwise'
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
import { ArrowLeft, ArrowRight } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'

/** Rendered once, served to everyone from the CDN, refreshed within the hour. */
export const revalidate = 3600

type Params = Promise<{ subject: string; week: string }>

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
  const { subject, week } = await params
  const weekNo = weekFromParam(week)
  return weekNo ? getWeekReader(subject, weekNo) : null
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = await load(params)
  if (!data) return { title: 'Week not found', robots: { index: false } }
  const short = shortName(data.subject)
  return pageMetadata({
    title: `${short} Week ${data.week.weekNo} Important Questions with Solutions`,
    description: `Week ${data.week.weekNo} important questions on ${data.week.topic}, based on the recent changing exam patterns, with worked solutions.`,
    path: weekwisePaths.week(data.subject.slug, data.week.weekNo),
  })
}

export default async function WeekReader({ params }: { params: Params }) {
  const data = await load(params)
  if (!data) notFound()
  const { subject, week, allWeeks, questions } = data
  const short = shortName(subject)
  const art = artFor('subjects', subject.slug)
  const frames = await subjectFrames(subject.slug)
  const alts = branchCrumbs(frames, [{ label: `${short} week-wise`, href: weekwisePaths.hub(subject.slug) }, { label: `Week ${week.weekNo}` }])

  // What anyone sees of the week: its first questions, without their answers. The rest, and every solution, open after a sign-in.
  const preview = leadIn(questions)
  const open = new Set(preview.map((question) => question.number))
  const index = allWeeks.findIndex((entry) => entry.weekNo === week.weekNo)
  const previous = index > 0 ? allWeeks[index - 1] : null
  const next = index >= 0 && index < allWeeks.length - 1 ? allWeeks[index + 1] : null

  return (
    <div className={`${SHELL} py-6 max-lg:pb-24`}>
      <BranchBreadcrumb
        crumbs={frames.length ? alts[frames[0].slug] : [{ label: 'Home', href: '/' }, { label: 'Week-wise questions', href: weekwisePaths.index }, { label: short, href: weekwisePaths.hub(subject.slug) }, { label: `Week ${week.weekNo}` }]}
        alts={alts}
        subject={subject.slug}
      />
      <TitleCard
        back={weekwisePaths.hub(subject.slug)}
        icon={art ? <Art src={art} size={48} alt={short} /> : undefined}
        title={weekwiseTitles.weekHeading(subject, week.weekNo)}
        share
      />

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <aside className="hidden rounded-card border border-rule bg-surface lg:sticky lg:top-20 lg:order-last lg:block">
          <div className="p-4">
            <Link href={paths.practice(week.setId, 'learning')} prefetch={false} className={buttonClass('primary', 'lg', 'w-full justify-center')}>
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
            Week {week.weekNo} of {subject.name}: {week.topic}. Extra important questions based on the recent, changing patterns of the exams, from basic to advanced. Practise them in learning mode: each question has a worked solution.
          </p>
          {preview.map((question) => (
            <PaperQuestion key={question.id} question={question} copies={[]} hideMarks />
          ))}
          <PaperLock
            unit="week"
            setId={week.setId}
            shown={preview.length}
            total={questions.length}
            locked={questions
              .filter((question) => !open.has(question.number))
              .map((question) => ({ number: question.number, title: readable(titleText(question, 140)).slice(0, 90), marks: null }))}
          />

          <nav aria-label="Other weeks" className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            {previous ? (
              <Link href={weekwisePaths.week(subject.slug, previous.weekNo)} className="flex items-center gap-3 rounded-card border border-rule bg-surface px-4 py-3 hover:border-rule-strong">
                <ArrowLeft size={18} aria-hidden="true" className="shrink-0 text-ink-faint" />
                <span className="min-w-0">
                  <span className="block text-micro text-ink-faint">Previous week</span>
                  <span className="block truncate text-ui text-ink">Week {previous.weekNo}: {previous.topic}</span>
                </span>
              </Link>
            ) : (
              <span />
            )}
            {next ? (
              <Link href={weekwisePaths.week(subject.slug, next.weekNo)} className="flex items-center justify-end gap-3 rounded-card border border-rule bg-surface px-4 py-3 text-right hover:border-rule-strong">
                <span className="min-w-0">
                  <span className="block text-micro text-ink-faint">Next week</span>
                  <span className="block truncate text-ui text-ink">Week {next.weekNo}: {next.topic}</span>
                </span>
                <ArrowRight size={18} aria-hidden="true" className="shrink-0 text-ink-faint" />
              </Link>
            ) : null}
          </nav>
        </div>
      </div>

      {/* On a phone the button stays at the bottom of the screen, not of the page. */}
      <div
        className="fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-surface px-4 pt-3 lg:hidden"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}
      >
        <Link href={paths.practice(week.setId, 'learning')} prefetch={false} className={buttonClass('primary', 'lg', 'w-full justify-center')}>
          Start practising
        </Link>
      </div>
    </div>
  )
}
