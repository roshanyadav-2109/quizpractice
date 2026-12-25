import type { Metadata, Viewport } from 'next'
import { MusicRoot } from '@/components/music/MusicRoot'
import { Inter, JetBrains_Mono } from 'next/font/google'
import './globals.css'
import { SiteHeader } from '@/components/site/SiteHeader'
import { SiteChrome } from '@/components/site/SiteChrome'
import { SiteFooter } from '@/components/site/SiteFooter'
import { QualifierBar } from '@/components/site/QualifierBar'
import { AuthProvider } from '@/components/site/AuthDialog'
import { OfflineBanner } from '@/components/site/OfflineBanner'
import { RouteProgress } from '@/components/site/RouteProgress'
import { GoogleAnalytics } from '@/components/site/GoogleAnalytics'
import { ViewerProvider } from '@/components/site/Viewer'
import { DeviceBeacon } from '@/components/site/DeviceBeacon'
import { ShareTracker } from '@/components/site/ShareTracker'
import { MusicPromo } from '@/components/site/MusicPromo'
import { JsonLd } from '@/components/seo/JsonLd'
import { ORIGIN, SITE } from '@/lib/seo/site'
import { siteGraph } from '@/lib/seo/jsonld'

/**
 * Everything that is words or numbers, in Inter (as on unknowniitians.com):
 * regular for text, medium for headings, light for large display lines and
 * quiet secondary copy, semibold for the result page's headline figures.
 */
const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  display: 'swap',
})

/**
 * Code blocks, and nothing else — so it is not preloaded: most pages have no
 * code, and a preloaded font is one more download standing between every
 * visitor and the first paint. A page with code fetches it when it draws.
 */
const jetbrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains',
  subsets: ['latin'],
  weight: ['400'],
  display: 'swap',
  preload: false,
})

export const metadata: Metadata = {
  metadataBase: new URL(ORIGIN),
  title: {
    default: `IITM BS PYQ — Previous Year Question Papers with Answers | ${SITE.name}`,
    template: `%s | ${SITE.name}`,
  },
  description: SITE.description,
  applicationName: SITE.siteName,
  authors: [{ name: SITE.publisher, url: SITE.publisherUrl }],
  creator: SITE.publisher,
  publisher: SITE.publisher,
  category: 'education',
  // No canonical here: it would be inherited by every page that forgot its
  // own and point them all at the home page. Each page sets its own.
  openGraph: {
    type: 'website',
    siteName: SITE.siteName,
    locale: SITE.locale,
    title: 'IITM BS PYQ — Previous Year Question Papers with Answers',
    description: SITE.description,
  },
  twitter: { card: 'summary_large_image' },
  robots: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 },
  formatDetection: { telephone: false, email: false, address: false },
  // Search Console and Bing Webmaster Tools ownership, when the tokens are set.
  verification: {
    ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION } : {}),
    ...(process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
      ? { other: { 'msvalidate.01': process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION } }
      : {}),
  },
}

export const viewport: Viewport = {
  themeColor: '#ffffff',
}

/**
 * Sets the theme before the first paint, so a visitor who chose dark never sees a white flash: the choice is read from
 * the device (localStorage "qs-theme") and written on <html> as data-theme. Light is the default.
 */
const THEME_SCRIPT = `try{var t=localStorage.getItem('qs-theme');if(t==='dark'){document.documentElement.setAttribute('data-theme','dark')}}catch(e){}`

/**
 * Marks the page when the browser holds a sign-in (the same cookie the viewer looks for, Viewer.tsx). The cards that
 * start as the signed-out ones stay out of sight until the viewer is known, so someone already signed in never sees the
 * sign-in card flash and then change.
 */
const SESSION_SCRIPT = `try{if(/(^|;\\s*)sb-[^=]+-auth-token(\\.\\d+)?=./.test(document.cookie)){document.documentElement.setAttribute('data-session','1')}}catch(e){}`

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: SESSION_SCRIPT }} />
        {/* For AI agents: the site described in plain text (llmstxt.org). */}
        <link rel="describedby" type="text/plain" href="/llms.txt" />
        {/* Proves to Google AdSense that this site is ours (with public/ads.txt). It loads nothing and sets no cookie: the ad
            script itself must not be added while the privacy policy says the site uses no advertising cookies. */}
        <meta name="google-adsense-account" content="ca-pub-9388973572671154" />
        {/* Google Analytics 4, on production only: in the head, where Google's tag check looks for it. */}
        <GoogleAnalytics />
      </head>
      <body
        className={`${inter.variable} ${jetbrainsMono.variable} flex min-h-screen flex-col antialiased`}
      >
        {/* Who runs the site, on every page: the identity search engines and
            AI assistants join the rest of the structured data to. */}
        <JsonLd data={siteGraph()} />
        {/* A bar across the top while the next page is on its way. */}
        <RouteProgress />
        {/* Sign-in is a dialog, available from anywhere on the site. */}
        <AuthProvider>
          {/* Who is signed in, known in the browser: the pages themselves are
              the same for everyone and served from the CDN. */}
          <ViewerProvider>
            {/* The exam runner and the teacher's studio own the whole viewport;
                SiteChrome hides the navigation and the footer on them. */}
            <SiteChrome>
              <SiteHeader />
            </SiteChrome>

            <DeviceBeacon />
            {/* Who arrived through a shared link, and what they went on to open (see /api/share). */}
            <ShareTracker />
            <main className="flex-1">{children}</main>

            <SiteChrome part="footer">
              <SiteFooter />
              <QualifierBar />
            </SiteChrome>
          </ViewerProvider>
        </AuthProvider>
        <OfflineBanner />
        {/* A one-time announcement of the study music, on public pages only. */}
        <MusicPromo />
        {/* The study music, once for the whole site: a song plays on from one paper to the next. */}
        <MusicRoot />
      </body>
    </html>
  )
}
