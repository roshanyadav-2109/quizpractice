/**
 * Google AdSense, on the production deployment only.
 *
 * AdSenseSettings sits in every page's <head> (src/app/layout.tsx): it loads nothing and sets no cookie. It proves to
 * Google that the site is ours, and asks for NON-PERSONALISED ads before any ad can be requested. The privacy policy
 * (sections 4.2, 7.3, 7.4 and 12) promises exactly that, for everyone, because the site does not know who is under
 * eighteen: change the policy first if this line is ever to go.
 *
 * AdSenseScript is Google's own tag, written as a plain async script (React puts it in the <head> once), so that
 * Google's check finds it in the HTML. Only the pages with a list to browse carry it: the home page, the papers and the
 * exams. Never a page where a student is solving a paper. The browser keeps it when a student moves on from such a page,
 * so Auto ads, if switched on in AdSense, must have /practice, /mistakes, /paper and /result excluded there.
 */
const CLIENT = 'ca-pub-9388973572671154'

const NON_PERSONALISED = '(window.adsbygoogle=window.adsbygoogle||[]).requestNonPersonalizedAds=1'

export function AdSenseSettings() {
  if (process.env.VERCEL_ENV !== 'production') return null
  return (
    <>
      <meta name="google-adsense-account" content={CLIENT} />
      <script dangerouslySetInnerHTML={{ __html: NON_PERSONALISED }} />
    </>
  )
}

export function AdSenseScript() {
  if (process.env.VERCEL_ENV !== 'production') return null
  return (
    <script
      async
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${CLIENT}`}
      crossOrigin="anonymous"
    />
  )
}
