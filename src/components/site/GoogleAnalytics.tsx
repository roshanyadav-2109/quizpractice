import Script from 'next/script'

/**
 * Google Analytics 4. Loaded after the page is interactive, so it never holds
 * up the first paint, and only on the production deployment — previews and
 * local development would count as visits otherwise.
 *
 * Page views as a student moves between pages are counted by GA4's enhanced
 * measurement ("page changes based on browser history events", on by
 * default), so nothing here tracks navigation by hand.
 *
 * GA sets cookies; the privacy policy says so (sections 1.2 and 6). Keep
 * Google signals and ad personalisation off in the GA property: the policy
 * promises no advertising use.
 */
// quizspacee.com's own property (made for the move, 2026-10-18) first; the old address's property (G-Q76DGZSFTS) is still
// sent the same page views, so its history carries on without a gap. Drop it once the new property is all you read.
const GA_IDS = (process.env.NEXT_PUBLIC_GA_ID || 'G-GZE4X7FEW1,G-Q76DGZSFTS').split(',').map((id) => id.trim()).filter(Boolean)

export function GoogleAnalytics() {
  if (process.env.VERCEL_ENV !== 'production') return null
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_IDS[0]}`} strategy="afterInteractive" />
      <Script id="ga4" strategy="afterInteractive">
        {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());${GA_IDS.map((id) => `gtag('config','${id}');`).join('')}`}
      </Script>
    </>
  )
}
