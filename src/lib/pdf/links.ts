import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { SOCIALS, type SocialNetwork } from '@/lib/seo/site'

/**
 * The channel links a paper's PDF prints, from Admin > PDF links (pdf_channel_links, migration 0076).
 *
 * A link is set for a branch, a branch's level, or one subject. A paper takes, for each channel, the most specific
 * link that matches it (subject, then level, then branch), and the site's own link (SOCIALS) where none is set.
 */
export const PDF_NETWORKS = ['telegram', 'whatsapp', 'instagram', 'youtube'] as const
export type PdfNetwork = (typeof PDF_NETWORKS)[number]

export interface ChannelLinkRow {
  id: number
  network: PdfNetwork
  program_id: string | null
  level_id: string | null
  subject_id: string | null
  url: string
  updated_at: string
}

export type PaperLinks = Record<PdfNetwork, string>

const siteLink = (network: SocialNetwork) => SOCIALS.find((entry) => entry.network === network)?.url ?? ''

export async function listChannelLinks(): Promise<ChannelLinkRow[]> {
  const { data, error } = await createAdminClient().from('pdf_channel_links').select('*').order('network').limit(2000)
  if (error) {
    console.error(`pdf_channel_links: ${error.message}`)
    return []
  }
  return (data ?? []) as ChannelLinkRow[]
}

/** How specific a row is for this paper: 3 its subject, 2 its level, 1 its branch, 0 not for it. */
function rank(row: ChannelLinkRow, place: { programId: string; levelId: string; subjectId: string }): number {
  if (row.program_id && row.program_id !== place.programId) return 0
  if (row.level_id && row.level_id !== place.levelId) return 0
  if (row.subject_id) return row.subject_id === place.subjectId ? 3 : 0
  if (row.level_id) return 2
  return row.program_id ? 1 : 0.5
}

export async function linksForPaper(place: { programId: string; levelId: string; subjectId: string }): Promise<PaperLinks> {
  const rows = await listChannelLinks()
  const links = {} as PaperLinks
  for (const network of PDF_NETWORKS) {
    let best: { score: number; url: string } = { score: 0, url: siteLink(network) }
    for (const row of rows) {
      if (row.network !== network) continue
      const score = rank(row, place)
      if (score > best.score) best = { score, url: row.url }
    }
    links[network] = best.url
  }
  return links
}
