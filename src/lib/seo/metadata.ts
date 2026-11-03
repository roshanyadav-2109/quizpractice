import type { Metadata } from 'next'
import { SITE, absolute } from './site'

/**
 * A page's metadata, the same shape everywhere: title, description, the
 * canonical address, and the Open Graph / X card that a shared link and an
 * AI assistant's preview are built from.
 *
 * Titles lead with what the page is about and end with the brand, which is
 * dropped when it would push the title past what a results page shows —
 * the words a student searched for matter more than the name after them.
 */

/**
 * About what a results page shows before cutting a title off — 580 pixels,
 * roughly 60 characters. The short brand is added only when it still fits;
 * the site's name is in og:site_name and the structured data either way.
 */
const TITLE_ROOM = 62

export function withBrand(title: string): string {
  const short = `${title} | ${SITE.shortName}`
  return short.length <= TITLE_ROOM ? short : title
}

/** Cut a description at a word near 155 characters — about what results pages show. */
export function clipDescription(text: string, max = 155): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  return `${flat.slice(0, max - 1).replace(/[\s,;:.–—-]+\S*$/, '')}…`
}

export interface PageMeta {
  /** Without the brand; it is added here. */
  title: string
  description: string
  path: string
  /** Index this page? Default yes. `follow` stays on either way. */
  index?: boolean
  /** An Open Graph image path; defaults to the site card. */
  image?: string
  type?: 'website' | 'article'
  /** ISO date, for articles and papers. */
  modified?: string | null
}

/**
 * The card a shared link shows. The home page and any page without a card of its own show the site's, so a link never goes out
 * without a picture; the pages that have an opengraph-image file of their own (an exam, a subject, a subject's exam, a paper or
 * year, a Week-wise week) show that one, so a shared sub page carries its own picture.
 */
function cardPath(path: string): string {
  const parts = path.split('/').filter(Boolean)
  const own =
    (parts[0] === 'exam' && parts.length === 2) ||
    (parts[0] === 'pyq' && parts.length >= 2 && parts.length <= 4 && parts[2] !== 'guide') ||
    (parts[0] === 'weekwise' && (parts.length === 2 || parts.length === 3))
  return own ? `${path.replace(/\/$/, '')}/opengraph-image` : '/opengraph-image'
}

export function pageMetadata({ title, description, path, index = true, image, type = 'website', modified }: PageMeta): Metadata {
  const fullTitle = withBrand(title)
  const desc = clipDescription(description)
  const url = absolute(path)
  const images = [{ url: absolute(image ?? cardPath(path)), width: 1200, height: 630, alt: title }]
  return {
    // `absolute`: the brand is already in, the root template must not add it again.
    title: { absolute: fullTitle },
    description: desc,
    // One language, one region: the page is its own en-IN and default version.
    alternates: { canonical: url, languages: { 'en-IN': url, 'x-default': url } },
    robots: index
      ? { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 }
      : { index: false, follow: true },
    openGraph: {
      type,
      url,
      title: fullTitle,
      description: desc,
      siteName: SITE.siteName,
      locale: SITE.locale,
      images,
      ...(type === 'article' && modified ? { modifiedTime: modified } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title: fullTitle,
      description: desc,
      images: images.map((img) => img.url),
    },
  }
}
