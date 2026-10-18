'use client'

import Link from 'next/link'
import { useViewer } from '@/components/site/Viewer'
import { SignInButton } from '@/components/site/AuthDialog'
import { Clock, LockSimple } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'

/**
 * Where a paper's free preview ends. The page is the same for every visitor
 * and is served from the CDN, so the card starts as the signed-out one — what
 * search engines see — and turns into "open the whole paper" in the browser
 * of a student who is signed in.
 *
 * Its class, `paper-locked`, is what the paper's structured data names as
 * the part of the page that needs a sign-in (isAccessibleForFree: false).
 */
/** A question past the free preview: listed so the paper's full size is plain, opened only after a sign-in. */
export interface LockedQuestion {
  number: number
  title: string
  marks: number | null
}

export function PaperLock({ setId, shown, total, locked = [], unit = 'paper' }: { setId: string; shown: number; total: number; locked?: LockedQuestion[]; unit?: string }) {
  const { status } = useViewer()
  const rest = total - shown
  if (rest <= 0) return null
  const learning = `/practice/${setId}?mode=learning&q=${shown + 1}`

  return (
    <section aria-labelledby="paper-locked" className="paper-locked viewer-pending rounded-card border border-rule bg-surface-2 px-5 py-6 sm:px-6">
      <div className="flex items-start gap-3">
        <LockSimple size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-muted" />
        <div className="min-w-0">
          <h2 id="paper-locked" className="text-card font-medium text-ink">
            {unit !== 'paper' ? 'More questions' : rest === 1 ? 'One more question' : `${rest} more questions`} in this {unit}
          </h2>
          <p className="mt-1 max-w-[62ch] text-ui leading-relaxed text-ink-muted">
            {status === 'signed-in'
              ? `Open the whole ${unit} in learning mode, with every answer and explanation${unit === 'paper' ? ', or take it as a timed mock test' : ''}.`
              : (unit === 'paper'
                ? 'Sign in with Google — it is free — to see every question with its answer and explanation, practise it in learning mode, or take it as a timed mock test.'
                : 'Authorise with Google to see every question with its answer and explanation and practise it in learning mode.')}
          </p>
          {locked.length ? (
            <ol className="mt-4 flex flex-col gap-2">
              {locked.map((question) => {
                const href = `/practice/${setId}?mode=learning&q=${question.number}`
                const row = 'flex w-full items-center gap-3 rounded-md border border-rule bg-surface px-3 py-2.5 text-left hover:border-rule-strong'
                const content = (
                  <>
                    <span className="shrink-0 text-meta font-medium text-ink-muted tabular-nums">Q{question.number}</span>
                    <span className="min-w-0 flex-1 truncate text-ui text-ink">{question.title || `Question ${question.number}`}</span>
                    {question.marks ? (
                      <span className="shrink-0 text-meta text-ink-faint tabular-nums">
                        {question.marks} {question.marks === 1 ? 'mark' : 'marks'}
                      </span>
                    ) : null}
                    <LockSimple size={16} aria-label={unit === 'paper' ? 'Locked until you sign in' : 'Locked until you authorise'} className="shrink-0 text-ink-faint" />
                  </>
                )
                return (
                  <li key={question.number}>
                    {status === 'signed-in' ? (
                      <Link href={href} prefetch={false} className={row}>
                        {content}
                      </Link>
                    ) : (
                      <SignInButton next={href} className={row}>
                        {content}
                      </SignInButton>
                    )}
                  </li>
                )
              })}
            </ol>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            {status === 'signed-in' ? (
              <>
                <Link href={learning} className={buttonClass('primary', 'md')}>
                  Open all {total} questions
                </Link>
                <Link href={`/paper/${setId}`} prefetch={false} className={buttonClass('outline', 'md')}>
                  <Clock size={16} aria-hidden="true" />
                  Take as mock test
                </Link>
              </>
            ) : (
              <SignInButton next={learning} className={buttonClass('primary', 'md', 'h-auto min-h-10 max-w-full py-2 text-center whitespace-normal')}>
                {unit === 'paper' ? `Sign in with Google to see all ${total}` : 'Authorise with Google to see all the questions'}
              </SignInButton>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
