import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Page, PageHeader } from '@/components/site/Page'
import { LegalLayout } from '@/components/site/LegalLayout'
import { publicEnv } from '@/lib/env'

export const metadata: Metadata = {
  title: 'Refund and cancellation policy',
  description:
    'Payments for Quiz Space by Unknown IITians are final: no refunds and no cancellations once a purchase is complete, with the treatment of failed and duplicate payments.',
}

const UPDATED = '12 October 2026'

/**
 * The refund and cancellation policy: all payments are final. A payment gateway reviews that a site publishes one
 * before it takes live payments. A failed or duplicate debit is not a purchase: the bank or the gateway reverses it
 * under RBI rules, which is why section 4 exists.
 *
 * Linked from the footer of every page, beside the Terms.
 */
export default function RefundsPage() {
  return (
    <Page>
      <PageHeader title="Refund and cancellation policy" meta={`Last updated ${UPDATED}`} />

      <LegalLayout>
        <article className="text-body text-ink">
          <p className="text-ink-muted">
            THIS REFUND AND CANCELLATION POLICY (hereinafter the &ldquo;Policy&rdquo;) governs every payment made to
            Unknown IITians (hereinafter &ldquo;the Company&rdquo;, &ldquo;We&rdquo;, &ldquo;Us&rdquo; or &ldquo;Our&rdquo;),
            the proprietor and operator of Quiz Space, in respect of any paid plan, pass, subscription, test series or other
            paid facility of the Service (hereinafter each a &ldquo;Paid Service&rdquo;). It is incorporated by reference
            into, and forms an integral part of, the{' '}
            <Link href="/terms" className={LINK}>
              Terms of Use
            </Link>
            , and the making of any payment shall be deemed conclusive evidence that the User has read, understood and
            accepted it.
          </p>

          <Heading>1. Payments Final and Non-Refundable</Heading>
          <Clause n="1.1">
            Every payment made for a Paid Service is final and non-refundable. The Company shall not refund any such
            payment, whether in whole or in part, and whether by way of credit, exchange or otherwise, for any reason
            whatsoever, and without limitation upon the generality of the foregoing, notwithstanding a change of mind or the
            purchase of a Paid Service by mistake; the failure to use, or the partial use of, the Paid Service during the
            period for which it was purchased; dissatisfaction with the Content or with the result obtained in any
            examination; any change in the User&rsquo;s course, level, term or examination schedule; or the suspension or
            termination of the User&rsquo;s account for breach of the Terms of Use.
          </Clause>

          <Heading>2. No Cancellation</Heading>
          <Clause n="2.1">
            A purchase of a Paid Service may not be cancelled, withdrawn or rescinded once payment has been completed.
            Access to the Paid Service shall continue until the expiry of the period for which it was purchased and shall
            then cease, and shall not be suspended, extended, transferred to another account or exchanged for any other
            plan.
          </Clause>

          <Heading>3. Notice Before Payment</Heading>
          <Clause n="3.1">
            The User undertakes to read the description, price and period of a Paid Service before making payment. Prices are
            stated in Indian Rupees. The free preview of every paper, and every other facility available without payment,
            are provided so that the User may assess the Service before purchase, and the User acknowledges that the
            opportunity so afforded constitutes sufficient basis for the decision to purchase.
          </Clause>

          <Heading id="failed">4. Failed and Duplicate Payments</Heading>
          <Clause n="4.1">
            A payment which fails, or which is debited more than once in respect of the same purchase, does not constitute a
            completed purchase of a Paid Service. Where any sum has been debited from the User&rsquo;s account in such
            circumstances, it shall be reversed to the original method of payment by the User&rsquo;s bank or by the payment
            gateway through which the transaction was processed, within the periods prescribed by the Reserve Bank of India.
          </Clause>
          <Clause n="4.2">
            Should a reversal not have reached the User within seven working days, the User shall write to <Contact />,
            furnishing the transaction reference, the date and the amount, whereupon the Company shall pursue the matter with
            the payment gateway on the User&rsquo;s behalf.
          </Clause>

          <Heading>5. Amendment</Heading>
          <Clause n="5.1">
            The Company may revise this Policy from time to time. The date stated at the head of this page records the date
            of the latest revision, and the Policy in force at the time a payment is made shall govern that payment.
          </Clause>

          <Heading id="contact">6. Contact and Grievance Officer</Heading>
          <Clause n="6.1">
            Every enquiry concerning a payment shall be addressed to <Contact />. Every complaint and legal notice shall be
            addressed to the Grievance Officer of the Company at <Contact kind="legal" />, and shall be dealt with in
            accordance with the Terms of Use.
          </Clause>
        </article>
      </LegalLayout>
    </Page>
  )
}

const LINK = 'text-accent underline-offset-2 hover:underline'

function Heading({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="mt-10 mb-2 scroll-mt-24 text-card font-medium text-ink">
      {children}
    </h2>
  )
}

/** One numbered clause, set as a paragraph: the number hangs in the margin and the text runs across the width. */
function Clause({ n, children }: { n: string; children: ReactNode }) {
  return (
    <p className="mt-3 grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2 leading-relaxed text-ink">
      <span className="text-ink-faint tabular-nums">{n}</span>
      <span>{children}</span>
    </p>
  )
}

/** `legal` for grievances and notices, `desk` for everything else, as on the Terms page. */
function Contact({ kind = 'desk' }: { kind?: 'desk' | 'legal' }) {
  const email = kind === 'legal' ? publicEnv.legalEmail : publicEnv.contactEmail
  if (!email) return <span className="text-ink-muted">[contact email — the site owner adds it here]</span>
  return (
    <a href={`mailto:${email}`} className={LINK}>
      {email}
    </a>
  )
}
