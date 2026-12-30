'use client'

import Link from 'next/link'
import { useViewer } from '@/components/site/Viewer'
import { SignInButton } from '@/components/site/AuthDialog'
import { LockSimple } from '@/components/ui/icons'

/** A past question beyond the free preview: its title, where it comes from and its marks. It opens its own paper on the practice screen, after a sign-in. */
export interface LockedPyq {
  key: string
  href: string
  number: number
  title: string
  source: string
  marks: number | null
}

const ROW = 'flex w-full items-center gap-3 rounded-md border border-rule bg-surface px-3 py-2.5 text-left hover:border-rule-strong'

export function PyqLocked({ items }: { items: LockedPyq[] }) {
  const { status } = useViewer()
  if (!items.length) return null
  return (
    <section className="paper-locked viewer-pending rounded-card border border-rule bg-surface-2 px-5 py-6 sm:px-6">
      <div className="flex items-start gap-3">
        <LockSimple size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-muted" />
        <div className="min-w-0 flex-1">
          <h2 className="text-card font-medium text-ink">More questions</h2>
          <p className="mt-1 max-w-[62ch] text-ui leading-relaxed text-ink-muted">
            {status === 'signed-in'
              ? 'Open a question in its paper, in learning mode, with its answer and explanation.'
              : 'Authorise with Google to see every question with its answer and explanation and practise it in learning mode.'}
          </p>
          <ol className="mt-4 flex flex-col gap-2">
            {items.map((item) => {
              const content = (
                <>
                  <span className="shrink-0 text-meta font-medium text-ink-muted tabular-nums">Q{item.number}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ui text-ink">{item.title || `Question ${item.number}`}</span>
                    <span className="block truncate text-meta text-ink-faint">{item.source}</span>
                  </span>
                  {item.marks ? (
                    <span className="shrink-0 text-meta text-ink-faint tabular-nums">
                      {item.marks} {item.marks === 1 ? 'mark' : 'marks'}
                    </span>
                  ) : null}
                  <LockSimple size={16} aria-label="Locked until you authorise" className="shrink-0 text-ink-faint" />
                </>
              )
              return (
                <li key={item.key}>
                  {status === 'signed-in' ? (
                    <Link href={item.href} prefetch={false} className={ROW}>
                      {content}
                    </Link>
                  ) : (
                    <SignInButton next={item.href} className={ROW}>
                      {content}
                    </SignInButton>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </section>
  )
}
