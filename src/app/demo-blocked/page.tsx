import Link from 'next/link'
import { refusal } from '@/lib/access'
import { SHELL } from '@/components/site/Page'
import { EmptyState } from '@/components/ui/EmptyState'
import { buttonClass } from '@/components/ui/primitives'

// LOCAL DEMO ONLY (not committed): what a person sees when the protection stops them.
export const dynamic = 'force-dynamic'

function Panel({ n, title, where, children }: { n: number; title: string; where: string; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-ink-faint">Case {n} · {where}</p>
      <h2 className="mb-3 text-lg font-medium text-ink">{title}</h2>
      <div className="overflow-hidden rounded-lg border border-rule bg-surface">{children}</div>
    </section>
  )
}

function Screen({ reason, retryAfter }: { reason: 'cap' | 'pace' | 'blocked' | 'error'; retryAfter: number }) {
  const why = refusal({ reason, retryAfter })
  return (
    <div className="py-8">
      <EmptyState
        art="waiting-for-others"
        size="lg"
        title={why.title}
        actions={
          <Link href="/dashboard" className={buttonClass('primary', 'md')}>
            Back to your dashboard
          </Link>
        }
      >
        {why.message}
      </EmptyState>
    </div>
  )
}

export default function Demo() {
  return (
    <div className={`${SHELL} py-10`}>
      <h1 className="text-2xl font-medium text-ink">What the person sees when we stop them</h1>
      <p className="mb-8 mt-1 text-sm text-ink-muted">Local demo, nothing here is on the live site. Cases 1 and 2 are the two that apply to the scraper today.</p>

      <Panel n={1} where="Before our site: the Vercel firewall" title="He opens quizspace.unknowniitians.com from the blocked address 122.176.158.89">
        <div className="bg-white p-8 font-sans text-black">
          <p className="mb-4 rounded bg-yellow-100 px-3 py-2 text-xs text-yellow-900">
            Approximation. Vercel sends the real page itself; I cannot reproduce its exact wording. What is certain: status <b>403 Forbidden</b>, header <b>x-vercel-mitigated: deny</b>, and the request never reaches our site.
          </p>
          <p className="text-[15px]">
            <b>403</b> Forbidden
          </p>
          <p className="mt-1 text-sm text-neutral-600">The request was blocked. He sees no Quiz Space page, no logo and no explanation from us.</p>
        </div>
      </Panel>

      <Panel n={2} where="Sign-in dialog, a banned account" title="He tries to sign in with one of the six banned Google accounts">
        <div className="mx-auto my-6 w-full max-w-sm rounded-xl border border-rule bg-surface p-6 shadow-sm">
          <p className="text-base font-medium text-ink">Sign in</p>
          <div className="mt-4 flex h-11 items-center justify-center rounded border border-rule text-sm text-ink-muted">Continue with Google</div>
          <p className="mt-3 text-xs text-incorrect">User is banned</p>
          <p className="mt-3 text-[0.6875rem] text-ink-faint">
            That line is Supabase&apos;s own message (&quot;User is banned&quot;); I have not been able to trigger it live. It reveals the account is banned. A softer line is a one-line change.
          </p>
        </div>
      </Panel>

      <Panel n={3} where="Our site, a paper he tries to open" title="From a blocked address, or an address a banned account used (24-hour block), signed in with another account">
        <Screen reason="blocked" retryAfter={3600} />
      </Panel>

      <Panel n={4} where="Sign-in redirect, blocked network" title="He signs in with a new account from a blocked address">
        <div className="mx-auto my-6 w-full max-w-sm rounded-xl border border-rule bg-surface p-6 shadow-sm">
          <p className="text-base font-medium text-ink">Sign in</p>
          <div className="mt-4 flex h-11 items-center justify-center rounded border border-rule text-sm text-ink-muted">Continue with Google</div>
          <p className="mt-3 text-xs text-incorrect">Sign-in is paused for this network for a while because its activity looked automated. Try again later or from another network.</p>
        </div>
      </Panel>

      <Panel n={5} where="Our site, a paper (rule: Paper limits)" title="A signed-in account that reached the daily or hourly limit">
        <Screen reason="cap" retryAfter={3600} />
      </Panel>

      <Panel n={6} where="Our site, a paper (rule: Pace, when set to Enforce)" title="A signed-in account that opens papers faster than the wait">
        <Screen reason="pace" retryAfter={20} />
      </Panel>

      <Panel n={7} where="Our site, a paper, when the database is busy" title="A momentary error (after one automatic retry)">
        <Screen reason="error" retryAfter={5} />
      </Panel>
    </div>
  )
}
