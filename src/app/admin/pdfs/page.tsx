import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getSeoCatalogue, type PaperEntry } from '@/lib/seo/catalogue'
import { shortName, sittingDate } from '@/lib/seo/names'
import { pdfDownloadsOn } from '@/lib/settings'
import { PdfSwitch } from './PdfSwitch'

export const dynamic = 'force-dynamic'

type SearchParams = Promise<{ user?: string; paper?: string }>

interface DownloadRow {
  id: number
  user_id: string
  set_id: string
  email: string | null
  ip: string | null
  created_at: string
}

const TABLE = 'w-full min-w-[760px] text-left text-xs'
const HEAD = 'bg-surface-2 text-ink-muted'
const CELL = 'px-3 py-2 align-top'

const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

function paperName(paper: PaperEntry | undefined): string {
  if (!paper) return 'A paper no longer listed'
  return `${shortName(paper.subject)} ${paper.examType.name} ${sittingDate(paper.sessionDate)}${paper.setsInSitting > 1 ? ` Set ${paper.setCode}` : ''}`
}

/** The downloads of the last `days` days. Read at request time; a server page renders once per request. */
function within(rows: DownloadRow[], days: number): DownloadRow[] {
  const since = Date.now() - days * 24 * 3600_000
  return rows.filter((row) => Date.parse(row.created_at) >= since)
}

/**
 * PYQ PDF downloads (supabase/migrations/0076_pdf_downloads.sql): who downloaded which paper, how many times and when.
 * A leaked PDF names its downloader at the foot of each page (email partly hidden); the full email is here. Admins
 * only: it names people.
 */
export default async function PdfDownloadsPage({ searchParams }: { searchParams: SearchParams }) {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') redirect('/admin')
  const { user, paper } = await searchParams
  const uuid = /^[0-9a-f-]{36}$/i

  const admin = createAdminClient()
  let query = admin.from('pdf_downloads').select('id, user_id, set_id, email, ip, created_at').order('created_at', { ascending: false }).limit(5000)
  if (user && uuid.test(user)) query = query.eq('user_id', user)
  if (paper && uuid.test(paper)) query = query.eq('set_id', paper)
  const [{ data, error }, catalogue, downloadsOn] = await Promise.all([query, getSeoCatalogue(), pdfDownloadsOn()])
  if (error) console.error(`admin pdfs: ${error.message}`)
  const rows = (data ?? []) as DownloadRow[]

  const lastDay = within(rows, 1)
  const lastWeek = within(rows, 7)

  // Per account and per account-and-paper, over the rows shown.
  const perPair = new Map<string, number>()
  const people = new Map<string, { id: string; email: string | null; downloads: number; papers: Set<string>; last: string }>()
  for (const row of rows) {
    perPair.set(`${row.user_id}|${row.set_id}`, (perPair.get(`${row.user_id}|${row.set_id}`) ?? 0) + 1)
    const person = people.get(row.user_id) ?? { id: row.user_id, email: row.email, downloads: 0, papers: new Set<string>(), last: row.created_at }
    person.downloads += 1
    person.papers.add(row.set_id)
    people.set(row.user_id, person)
  }
  const top = [...people.values()].sort((a, b) => b.downloads - a.downloads).slice(0, 25)

  // Per paper: how often it was downloaded, by how many accounts, and when first and last.
  const papers = new Map<string, { id: string; downloads: number; accounts: Set<string>; first: string; last: string }>()
  for (const row of rows) {
    const item = papers.get(row.set_id) ?? { id: row.set_id, downloads: 0, accounts: new Set<string>(), first: row.created_at, last: row.created_at }
    item.downloads += 1
    item.accounts.add(row.user_id)
    // Rows come newest first, so the last row seen for a paper is its first download.
    item.first = row.created_at
    papers.set(row.set_id, item)
  }
  const topPapers = [...papers.values()].sort((a, b) => b.downloads - a.downloads || b.accounts.size - a.accounts.size).slice(0, 50)

  const filtered = user || paper

  return (
    <div>
      <div className="mb-4">
        <h2 className="font-medium text-ink">PDF downloads</h2>
        <p className="text-xs text-ink-muted">
          Every PYQ paper downloaded as a PDF: who, which paper, how many times and when. The PDF itself prints the downloader&rsquo;s
          email, partly hidden, at the foot of each page.
        </p>
        {filtered ? (
          <p className="mt-1 text-xs">
            Showing {user ? 'one account' : 'one paper'}.{' '}
            <Link href="/admin/pdfs" className="text-accent hover:underline">
              Show all downloads
            </Link>
          </p>
        ) : null}
      </div>

      <PdfSwitch initial={downloadsOn} />

      <dl className="mb-6 grid grid-cols-2 divide-x divide-y divide-rule rounded-[3px] border border-rule text-center sm:grid-cols-3">
        {[
          ['Last 24 hours', lastDay.length],
          ['Last 7 days', lastWeek.length],
          ['Accounts, last 7 days', new Set(lastWeek.map((row) => row.user_id)).size],
          [filtered ? 'Downloads shown' : 'Downloads, all time', rows.length],
          [filtered ? 'Accounts shown' : 'Accounts, all time', people.size],
          [filtered ? 'Papers shown' : 'Papers downloaded, all time', papers.size],
        ].map(([label, value]) => (
          <div key={label} className="px-3 py-3">
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="mt-0.5 text-lg text-ink tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {rows.length === 0 ? (
        <p className="text-xs text-ink-muted">No PDFs have been downloaded yet.</p>
      ) : (
        <>
          {user ? null : (
            <>
              <h3 className="mb-2 text-[0.8125rem] font-medium text-ink">Who downloads most</h3>
              <div className="mb-6 overflow-x-auto rounded-[3px] border border-rule">
                <table className={TABLE}>
                  <thead className={HEAD}>
                    <tr>
                      {['Account', 'Downloads', 'Different papers', 'Last download'].map((head) => (
                        <th key={head} className={`${CELL} font-medium`}>
                          {head}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {top.map((person) => (
                      <tr key={person.id}>
                        <td className={CELL}>
                          <Link href={`/admin/pdfs?user=${person.id}`} className="text-ink hover:underline">
                            {person.email ?? person.id}
                          </Link>
                        </td>
                        <td className={`${CELL} font-mono`}>{person.downloads}</td>
                        <td className={`${CELL} font-mono`}>{person.papers.size}</td>
                        <td className={CELL}>{when.format(new Date(person.last))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {paper ? null : (
            <>
              <h3 className="mb-2 text-[0.8125rem] font-medium text-ink">Most downloaded papers</h3>
              <div className="mb-6 overflow-x-auto rounded-[3px] border border-rule">
                <table className={TABLE}>
                  <thead className={HEAD}>
                    <tr>
                      {['Paper', 'Downloads', 'Accounts', 'First download', 'Last download'].map((head) => (
                        <th key={head} className={`${CELL} font-medium`}>
                          {head}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {topPapers.map((item) => {
                      const entry = catalogue.paperBySetId.get(item.id)
                      return (
                        <tr key={item.id}>
                          <td className={CELL}>
                            <Link href={`/admin/pdfs?paper=${item.id}`} className="text-ink hover:underline">
                              {paperName(entry)}
                            </Link>
                            {entry ? (
                              <Link href={entry.path} className="ml-2 text-accent hover:underline">
                                open
                              </Link>
                            ) : null}
                          </td>
                          <td className={`${CELL} font-mono`}>{item.downloads}</td>
                          <td className={`${CELL} font-mono`}>{item.accounts.size}</td>
                          <td className={`${CELL} whitespace-nowrap`}>{when.format(new Date(item.first))}</td>
                          <td className={`${CELL} whitespace-nowrap`}>{when.format(new Date(item.last))}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {papers.size > topPapers.length ? (
                <p className="-mt-4 mb-6 text-xs text-ink-muted">The 50 most downloaded of {papers.size} papers shown.</p>
              ) : null}
            </>
          )}

          <h3 className="mb-2 text-[0.8125rem] font-medium text-ink">Downloads, newest first</h3>
          <div className="overflow-x-auto rounded-[3px] border border-rule">
            <table className={TABLE}>
              <thead className={HEAD}>
                <tr>
                  {['When', 'Account', 'Paper', 'Times this account downloaded it', 'Address'].map((head) => (
                    <th key={head} className={`${CELL} font-medium`}>
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {rows.slice(0, 500).map((row) => {
                  const entry = catalogue.paperBySetId.get(row.set_id)
                  return (
                    <tr key={row.id}>
                      <td className={`${CELL} whitespace-nowrap`}>{when.format(new Date(row.created_at))}</td>
                      <td className={CELL}>
                        <Link href={`/admin/pdfs?user=${row.user_id}`} className="text-ink hover:underline">
                          {row.email ?? row.user_id}
                        </Link>
                      </td>
                      <td className={CELL}>
                        <Link href={`/admin/pdfs?paper=${row.set_id}`} className="text-ink hover:underline">
                          {paperName(entry)}
                        </Link>
                        {entry ? (
                          <Link href={entry.path} className="ml-2 text-accent hover:underline">
                            open
                          </Link>
                        ) : null}
                      </td>
                      <td className={`${CELL} font-mono`}>{perPair.get(`${row.user_id}|${row.set_id}`)}</td>
                      <td className={`${CELL} font-mono`}>{row.ip ?? ''}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {rows.length > 500 ? <p className="mt-2 text-xs text-ink-muted">The newest 500 of {rows.length} shown.</p> : null}
        </>
      )}
    </div>
  )
}
