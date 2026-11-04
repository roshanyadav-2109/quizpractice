import { redirect } from 'next/navigation'
import { getCurrentProfile } from '@/lib/supabase/server'
import { getBrowseTree } from '@/lib/queries'
import { listChannelLinks } from '@/lib/pdf/links'
import { SOCIALS } from '@/lib/seo/site'
import { ChannelLinkForm, RemoveLink, type Branch } from './ChannelLinkForm'

export const dynamic = 'force-dynamic'

const LABEL: Record<string, string> = { telegram: 'Telegram', whatsapp: 'WhatsApp', instagram: 'Instagram', youtube: 'YouTube' }
const TABLE = 'w-full min-w-[640px] text-left text-xs'
const CELL = 'px-3 py-2 align-top'

/**
 * The channel links printed in the PYQ PDFs (src/lib/pdf/links.ts): Telegram, WhatsApp, Instagram and YouTube, set
 * per branch, per branch and level, or per subject. A paper's PDF uses the most specific link that matches it.
 */
export default async function PdfLinksPage() {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') redirect('/admin')

  const [tree, rows] = await Promise.all([getBrowseTree(), listChannelLinks()])
  const branches: Branch[] = tree.map((program) => ({
    id: program.id,
    name: program.name,
    levels: program.levels.map((level) => ({
      id: level.id,
      name: level.name,
      subjects: level.subjects.map((subject) => ({ id: subject.id, name: subject.name })),
    })),
  }))
  const names = new Map<string, string>()
  for (const branch of branches) {
    names.set(branch.id, branch.name)
    for (const level of branch.levels) {
      names.set(level.id, level.name)
      for (const subject of level.subjects) names.set(subject.id, subject.name)
    }
  }
  const place = (row: (typeof rows)[number]) =>
    [row.program_id, row.level_id, row.subject_id]
      .filter((id): id is string => Boolean(id))
      .map((id) => names.get(id) ?? 'Removed')
      .join(', ') || 'Every branch'
  const depth = (row: (typeof rows)[number]) => (row.subject_id ? 3 : row.level_id ? 2 : row.program_id ? 1 : 0)
  const sorted = [...rows].sort((a, b) => a.network.localeCompare(b.network) || depth(a) - depth(b) || place(a).localeCompare(place(b)))

  return (
    <div>
      <div className="mb-4">
        <h2 className="font-medium text-ink">PDF links</h2>
        <p className="text-xs text-ink-muted">
          The Telegram, WhatsApp, Instagram and YouTube links printed in the PYQ PDFs. Choose only as far down as a link should
          reach: a branch alone covers all its levels and subjects, a branch and level covers that level&rsquo;s subjects, a subject
          only itself. The most specific link wins; where none is set, the site&rsquo;s own link is used.
        </p>
      </div>

      <ChannelLinkForm branches={branches} />

      <h3 className="mt-6 mb-2 text-[0.8125rem] font-medium text-ink">Links set</h3>
      {sorted.length === 0 ? (
        <p className="text-xs text-ink-muted">None yet: every PDF uses the site&rsquo;s own links.</p>
      ) : (
        <div className="overflow-x-auto rounded-[3px] border border-rule">
          <table className={TABLE}>
            <thead className="bg-surface-2 text-ink-muted">
              <tr>
                {['Channel', 'For', 'Link', ''].map((head) => (
                  <th key={head} className={`${CELL} font-medium`}>
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {sorted.map((row) => (
                <tr key={row.id}>
                  <td className={CELL}>{LABEL[row.network] ?? row.network}</td>
                  <td className={CELL}>{place(row)}</td>
                  <td className={`${CELL} break-all font-mono`}>{row.url}</td>
                  <td className={CELL}>
                    <RemoveLink id={row.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="mt-6 mb-2 text-[0.8125rem] font-medium text-ink">The site&rsquo;s own links, used where nothing is set</h3>
      <ul className="text-xs text-ink-muted">
        {SOCIALS.filter((social) => LABEL[social.network]).map((social) => (
          <li key={social.network}>
            {LABEL[social.network]}: <span className="font-mono">{social.url}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
