import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Page, PageHeader } from '@/components/site/Page'
import { FactTable } from '@/components/catalogue/SeoArticle'
import { publicEnv } from '@/lib/env'

/**
 * The business behind Quiz Space, under its legal name, for the payment gateway's review: a gateway checks that the site
 * it takes payments for names the business it signed up.
 *
 * Kept out of search on purpose. It is noindex and nofollow here and in an X-Robots-Tag header (next.config.ts), is not
 * in the sitemap, llms.txt or the footer, and nothing on the site links to it: it opens only from its address.
 */
export const metadata: Metadata = {
  title: 'Business details',
  description: 'The legal name of the business that owns and operates Quiz Space.',
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
}

const UPDATED = '27 October 2026'
const LEGAL_NAME = 'ANANTYA OVERSEAS'
const LINK = 'text-accent underline-offset-2 hover:underline'

export default function BusinessDetailsPage() {
  const contact = publicEnv.contactEmail
  const legal = publicEnv.legalEmail

  return (
    <Page>
      <PageHeader
        crumbs={[{ label: 'Home', href: '/' }, { label: 'Business details' }]}
        title="Business details"
        meta={`Last updated ${UPDATED}`}
      />

      <article className="max-w-[46rem] text-body leading-relaxed text-ink">
        <p className="text-ink-muted">
          Quiz Space (quizspacee.com), offered under the name Unknown IITians, is owned and operated by{' '}
          <strong className="font-semibold text-ink">{LEGAL_NAME}</strong>. {LEGAL_NAME} is the legal name of the business,
          and every payment made on quizspacee.com is received by {LEGAL_NAME}.
        </p>

        <div className="mt-6">
          <FactTable
            head={['Business', 'Details']}
            rows={[
              ['Legal name of the business', <strong key="name">{LEGAL_NAME}</strong>],
              ['Website', 'Quiz Space, quizspacee.com'],
              ['Brand', 'Quiz Space by Unknown IITians'],
              ['Payments received by', LEGAL_NAME],
              ...emailRows(contact, legal),
            ]}
          />
        </div>

        <p className="mt-6 text-ink-muted">
          The{' '}
          <Link href="/terms" className={LINK}>
            Terms of use
          </Link>
          ,{' '}
          <Link href="/privacy" className={LINK}>
            Privacy policy
          </Link>{' '}
          and{' '}
          <Link href="/refunds" className={LINK}>
            Refund and cancellation policy
          </Link>{' '}
          apply to every use of Quiz Space and every payment made on it.
        </p>
      </article>
    </Page>
  )
}

/** The site's two addresses as table rows: the desk, and the legal one where it differs. Either is left out until it is set. */
function emailRows(contact: string, legal: string): [string, ReactNode][] {
  const rows: [string, ReactNode][] = []
  if (contact) rows.push(['Contact', <Email key="contact" address={contact} />])
  if (legal && legal !== contact) rows.push(['Grievances and legal notices', <Email key="legal" address={legal} />])
  return rows
}

function Email({ address }: { address: string }) {
  return (
    <a href={`mailto:${address}`} className={LINK}>
      {address}
    </a>
  )
}
