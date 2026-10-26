import type { SitemapUrl } from './sitemap'
import { absolute } from './site'

/** Pages that are not built from the catalogue but belong in the sitemap. */
export function staticPages(): SitemapUrl[] {
  return [
    // The pages named for what a student searches: every paper as a mock test, quiz practice by subject, the answer keys.
    { loc: absolute('/mock-test'), changefreq: 'daily', priority: 0.8 },
    { loc: absolute('/quiz-practice'), changefreq: 'daily', priority: 0.8 },
    { loc: absolute('/answer-key'), changefreq: 'daily', priority: 0.8 },
    // Every OPPE paper of every course, and how the OPPE works and counts.
    { loc: absolute('/oppe'), changefreq: 'daily', priority: 0.8 },
    { loc: absolute('/about'), changefreq: 'monthly', priority: 0.5 },
    { loc: absolute('/privacy'), changefreq: 'yearly', priority: 0.2 },
    { loc: absolute('/terms'), changefreq: 'yearly', priority: 0.2 },
    { loc: absolute('/refunds'), changefreq: 'yearly', priority: 0.2 },
  ]
}
