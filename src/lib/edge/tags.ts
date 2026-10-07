/**
 * Which cache tags describe what PUBLIC pages show (the same for every visitor, and so also kept by Cloudflare): the taxonomy,
 * the paper list, announcements and exam dates, approved solutions and videos, and one paper's questions. When one of these is
 * refreshed, the copies of those pages at Cloudflare have to go too, at the same moment.
 *
 * Not these: `user:<id>` (one student's own attempts, refreshed on every submission), `search` and `activity` (read by pages that are
 * never kept). Refreshing those must not purge anything: a purge per student submission would empty the cache for everybody all day.
 */
const PUBLIC_TAGS = new Set(['taxonomy', 'catalogue', 'spotlight', 'solutions'])

export function affectsPublicPages(tag: string): boolean {
  return PUBLIC_TAGS.has(tag) || tag.startsWith('set:')
}

export function anyAffectsPublicPages(tags: readonly string[]): boolean {
  return tags.some(affectsPublicPages)
}
