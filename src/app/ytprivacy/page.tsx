import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Page, PageHeader } from '@/components/site/Page'
import { LegalLayout } from '@/components/site/LegalLayout'
import { publicEnv } from '@/lib/env'

/**
 * How Quiz Space uses YouTube API Services, kept apart from the main privacy policy for the YouTube API
 * audit. Deliberately unranked: noindex, nofollow, not in the sitemap and not linked from any page.
 */
export const metadata: Metadata = {
  title: 'YouTube API Services privacy notice',
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
}

const UPDATED = '26 December 2026'

export default function YtPrivacyPage() {
  return (
    <Page>
      <PageHeader title="YouTube API Services privacy notice" meta={`Last updated ${UPDATED}`} />

      <LegalLayout>
        <article className="text-body text-ink">
          <p className="text-ink-muted">
            This notice sets out how Unknown IITians (&ldquo;the Company&rdquo;, &ldquo;We&rdquo;, &ldquo;Us&rdquo;), the
            proprietor and operator of Quiz Space (&ldquo;the Service&rdquo;), uses YouTube API Services and handles the
            information obtained through them. It supplements the{' '}
            <Link href="/privacy" className={LINK}>
              Privacy Policy
            </Link>{' '}
            and the{' '}
            <Link href="/terms" className={LINK}>
              Terms of Use
            </Link>{' '}
            of the Service.
          </p>

          <Heading id="use">1. Use of YouTube API Services</Heading>
          <Clause n="1.1">
            The Service uses YouTube API Services. Educators approved by the Company record explanations of exam questions
            within the Service. When the educator chooses to upload a recording, the Service uploads it to the
            Company&rsquo;s own YouTube channel as an unlisted video. After review by an administrator, the video is shown
            to Users on the page of the question it explains, through the embedded YouTube player.
          </Clause>
          <Clause n="1.2">
            By watching, recording or uploading a video through the Service, the User agrees to be bound by the{' '}
            <a href="https://www.youtube.com/t/terms" className={LINK} target="_blank" rel="noopener noreferrer">
              YouTube Terms of Service
            </a>
            . Information collected by YouTube and Google is governed by the{' '}
            <a href="https://policies.google.com/privacy" className={LINK} target="_blank" rel="noopener noreferrer">
              Google Privacy Policy
            </a>
            .
          </Clause>

          <Heading id="accounts">2. Accounts Connected</Heading>
          <Clause n="2.1">
            Only the Company&rsquo;s own YouTube channel is connected to the Service, through permission granted once by the
            Company&rsquo;s administrator. No educator or student is asked to connect a YouTube or Google account for this
            purpose, and the Service does not access any User&rsquo;s YouTube account.
          </Clause>

          <Heading id="data">3. Information Sent and Received</Heading>
          <Clause n="3.1">
            Through YouTube API Services the Company sends the recorded video, its title and description, and the name of the
            educator who recorded it. It receives and stores the identifier of each uploaded video, together with its
            processing status, privacy status and whether it may be embedded.
          </Clause>
          <Clause n="3.2">
            This information is used solely to attach each video to the question it explains, to show the video to Users,
            and to let educators and administrators follow the progress of an upload. It is not sold, it is not used for
            advertising, and it is not shared with any other party.
          </Clause>

          <Heading id="storage">4. Storage and Security</Heading>
          <Clause n="4.1">
            The permission to the Company&rsquo;s channel is held in encrypted form on the Company&rsquo;s servers and is
            used only by the Service. The status of each video is refreshed from YouTube from time to time, so that the
            stored information remains current.
          </Clause>

          <Heading id="cookies">5. Cookies of the Embedded Player</Heading>
          <Clause n="5.1">
            When a User plays a video, the embedded YouTube player may collect information and set cookies or similar
            technologies on the User&rsquo;s device, in accordance with the Google Privacy Policy and beyond the control of
            the Company. The advertisements shown elsewhere upon the Service, and their cookies, are described in section 7
            of the{' '}
            <Link href="/privacy" className={LINK}>
              Privacy policy
            </Link>
            .
          </Clause>

          <Heading id="revoke">6. Revoking Access</Heading>
          <Clause n="6.1">
            The permission granted to the Service may be revoked at any time through the{' '}
            <a href="https://myaccount.google.com/permissions" className={LINK} target="_blank" rel="noopener noreferrer">
              Google security settings page
            </a>
            . Upon revocation the Service stops all access to the channel and deletes the stored permission.
          </Clause>

          <Heading id="delete">7. Deletion</Heading>
          <Clause n="7.1">
            An educator may ask for the removal of a video they uploaded, and any User may ask for the deletion of
            information obtained through YouTube API Services, by writing to <Contact />. The Company shall remove the video
            from the Service and delete that information within thirty days of the request. Information obtained through
            YouTube API Services is also deleted within thirty days after access is revoked.
          </Clause>

          <Heading id="contact">8. Contact</Heading>
          <Clause n="8.1">
            Questions about this notice may be addressed to <Contact />.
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

function Clause({ n, children }: { n: string; children: ReactNode }) {
  return (
    <p className="mt-3 grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2 leading-relaxed text-ink">
      <span className="text-ink-faint tabular-nums">{n}</span>
      <span>{children}</span>
    </p>
  )
}

/** The legal address (NEXT_PUBLIC_LEGAL_EMAIL), set on the live site. */
function Contact() {
  const email = publicEnv.legalEmail
  if (!email) return <span className="text-ink-muted">[contact email]</span>
  return (
    <a href={`mailto:${email}`} className={LINK}>
      {email}
    </a>
  )
}
