/**
 * Google Analytics 4, on the production deployment only — previews and local development would count as visits
 * otherwise.
 *
 * Written into the page's <head> as plain tags, exactly as Google's own snippet: Google's "is the tag installed?"
 * check reads the page's HTML, and a tag that only a script adds later (next/script) is a mere preload hint there, so
 * the check said "Google tag wasn't detected" although page views were being counted. `async` keeps it off the first
 * paint all the same.
 *
 * Page views as a student moves between pages are counted by GA4's enhanced measurement ("page changes based on
 * browser history events", on by default), so nothing here tracks navigation by hand.
 *
 * GA sets cookies; the privacy policy says so (sections 1.2 and 6). Keep Google signals and ad personalisation off in
 * the GA property: the policy promises that ads are never chosen by what a student does here.
 */
// quizspacee.com's own property (made for the move, 2026-10-18) first; the old address's property (G-Q76DGZSFTS) is still
// sent the same page views, so its history carries on without a gap. Drop it once the new property is all you read.
const GA_IDS = (process.env.NEXT_PUBLIC_GA_ID || 'G-GZE4X7FEW1,G-Q76DGZSFTS')
  .split(',')
  .map((id) => id.trim())
  .filter((id) => /^G-[A-Z0-9]+$/.test(id))

export function GoogleAnalytics() {
  if (process.env.VERCEL_ENV !== 'production' || GA_IDS.length === 0) return null
  const setup = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());${GA_IDS.map((id) => `gtag('config','${id}');`).join('')}`
  return (
    <>
      <script async src={`https://www.googletagmanager.com/gtag/js?id=${GA_IDS[0]}`} />
      <script dangerouslySetInnerHTML={{ __html: setup }} />
    </>
  )
}
