import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { SHARE_CODE, type ShareChannel } from '@/lib/share/code'

export const dynamic = 'force-dynamic'

type SearchParams = Promise<{ code?: string; by?: string }>

interface LinkRow {
  code: string
  sharer_id: string | null
  sharer_device: string | null
  path: string
  channel: ShareChannel
  created_at: string
}

interface EventRow {
  code: string
  kind: 'arrive' | 'view' | 'signin'
  device_id: string | null
  user_id: string | null
  path: string | null
  at: string
}

interface Person {
  id: string
  display_name: string | null
  email: string | null
}

interface OpenRow {
  user_id: string
  opened_at: string
  question_sets: {
    set_code: string | null
    question_papers: { session_date: string | null; subjects: { name: string } | null; exam_types: { name: string } | null } | null
  } | null
}

const CHANNEL: Record<ShareChannel, string> = {
  native: 'Share sheet',
  copy: 'Copied link',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  discord: 'Discord',
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })

const TABLE = 'w-full min-w-[760px] text-left text-xs'
const HEAD = 'bg-surface-2 text-ink-muted'
const CELL = 'px-3 py-2 align-top'

function personLabel(people: Map<string, Person>, id: string | null, device: string | null): { name: string; detail: string | null } {
  const person = id ? people.get(id) : null
  if (person) return { name: person.display_name ?? person.email ?? 'An account', detail: person.email }
  return { name: 'Not signed in', detail: device ? `browser ${device.slice(0, 8)}` : null }
}

/**
 * Share tracking (supabase/migrations/0058_share_tracking.sql): every shared link, who shared it and how, who arrived
 * through it, who of them signed in, and what they opened. Admins only: it names people.
 */
export default async function SharesPage({ searchParams }: { searchParams: SearchParams }) {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') redirect('/admin')
  const { code, by } = await searchParams
  if (code && SHARE_CODE.test(code)) return <ShareDetail code={code} />

  const admin = createAdminClient()
  let query = admin.from('share_links').select('code, sharer_id, sharer_device, path, channel, created_at').order('created_at', { ascending: false }).limit(300)
  if (by && /^[0-9a-f-]{36}$/i.test(by)) query = query.eq('sharer_id', by)
  const { data: linkData, error } = await query
  if (error) console.error(`admin shares: ${error.message}`)
  const links = (linkData ?? []) as LinkRow[]

  const codes = links.map((link) => link.code)
  const { data: eventData } = codes.length
    ? await admin.from('share_events').select('code, kind, device_id, user_id, path, at').in('code', codes).limit(20000)
    : { data: [] }
  const events = (eventData ?? []) as EventRow[]

  const ids = new Set<string>()
  for (const link of links) if (link.sharer_id) ids.add(link.sharer_id)
  const { data: peopleData } = ids.size ? await admin.from('profiles').select('id, display_name, email').in('id', [...ids]) : { data: [] }
  const people = new Map(((peopleData ?? []) as Person[]).map((person) => [person.id, person]))

  // Per link: the browsers that arrived, the accounts among them, the pages they went on to open.
  const stats = new Map<string, { arrived: Set<string>; accounts: Set<string>; views: number }>()
  for (const event of events) {
    const row = stats.get(event.code) ?? { arrived: new Set<string>(), accounts: new Set<string>(), views: 0 }
    if (event.kind === 'arrive') row.arrived.add(event.device_id ?? event.user_id ?? `${event.at}`)
    if (event.user_id) row.accounts.add(event.user_id)
    if (event.kind === 'view') row.views += 1
    stats.set(event.code, row)
  }

  // Per sharer: links shared, people brought in, accounts among them.
  const sharers = new Map<string, { id: string | null; device: string | null; links: number; arrived: number; accounts: number }>()
  for (const link of links) {
    const key = link.sharer_id ?? `device:${link.sharer_device ?? 'unknown'}`
    const row = sharers.get(key) ?? { id: link.sharer_id, device: link.sharer_device, links: 0, arrived: 0, accounts: 0 }
    const linkStats = stats.get(link.code)
    row.links += 1
    row.arrived += linkStats?.arrived.size ?? 0
    row.accounts += linkStats?.accounts.size ?? 0
    sharers.set(key, row)
  }
  const topSharers = [...sharers.values()].sort((a, b) => b.arrived - a.arrived || b.links - a.links).slice(0, 20)

  return (
    <div>
      <div className="mb-4">
        <h2 className="font-medium text-ink">Shares</h2>
        <p className="text-xs text-ink-muted">
          Every link shared from the site: who shared it and how, who arrived through it, who signed in, and what they opened.
          Open a link for the people behind it.
        </p>
        {by ? (
          <p className="mt-1 text-xs">
            Showing one person’s shares. <Link href="/admin/shares" className="text-accent hover:underline">Show everyone’s</Link>
          </p>
        ) : null}
      </div>

      {links.length === 0 ? (
        <p className="text-xs text-ink-muted">Nothing has been shared yet.</p>
      ) : (
        <>
          <h3 className="mb-2 text-[0.8125rem] font-medium text-ink">Who shares most</h3>
          <div className="mb-6 overflow-x-auto rounded-[3px] border border-rule">
            <table className={TABLE}>
              <thead className={HEAD}>
                <tr>
                  {['Shared by', 'Links shared', 'People who came', 'Of them signed in'].map((head) => (
                    <th key={head} className={`${CELL} font-medium`}>{head}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {topSharers.map((row) => {
                  const who = personLabel(people, row.id, row.device)
                  return (
                    <tr key={row.id ?? row.device ?? 'unknown'} className="border-t border-rule">
                      <td className={CELL}>
                        {row.id ? (
                          <Link href={`/admin/shares?by=${row.id}`} className="text-ink hover:underline">{who.name}</Link>
                        ) : (
                          <span className="text-ink">{who.name}</span>
                        )}
                        {who.detail ? <span className="block text-ink-faint">{who.detail}</span> : null}
                      </td>
                      <td className={`${CELL} font-mono`}>{row.links}</td>
                      <td className={`${CELL} font-mono`}>{row.arrived}</td>
                      <td className={`${CELL} font-mono`}>{row.accounts}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <h3 className="mb-2 text-[0.8125rem] font-medium text-ink">Shared links, newest first</h3>
          <div className="overflow-x-auto rounded-[3px] border border-rule">
            <table className={TABLE}>
              <thead className={HEAD}>
                <tr>
                  {['When', 'Shared by', 'Page', 'Through', 'People who came', 'Signed in', 'Pages opened', ''].map((head) => (
                    <th key={head} className={`${CELL} font-medium`}>{head}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {links.map((link) => {
                  const who = personLabel(people, link.sharer_id, link.sharer_device)
                  const row = stats.get(link.code)
                  return (
                    <tr key={link.code} className="border-t border-rule">
                      <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(link.created_at)}</td>
                      <td className={CELL}>
                        <span className="text-ink">{who.name}</span>
                        {who.detail ? <span className="block text-ink-faint">{who.detail}</span> : null}
                      </td>
                      <td className={`${CELL} break-all`}>
                        <a href={link.path} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{link.path}</a>
                      </td>
                      <td className={CELL}>{CHANNEL[link.channel] ?? link.channel}</td>
                      <td className={`${CELL} font-mono`}>{row?.arrived.size ?? 0}</td>
                      <td className={`${CELL} font-mono`}>{row?.accounts.size ?? 0}</td>
                      <td className={`${CELL} font-mono`}>{row?.views ?? 0}</td>
                      <td className={CELL}>
                        <Link href={`/admin/shares?code=${link.code}`} className="whitespace-nowrap text-accent hover:underline">
                          Who came
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

/** One shared link: who shared it, and everyone who came through it, with what they opened. */
async function ShareDetail({ code }: { code: string }) {
  const admin = createAdminClient()
  const [{ data: linkData }, { data: eventData }] = await Promise.all([
    admin.from('share_links').select('code, sharer_id, sharer_device, path, channel, created_at').eq('code', code).maybeSingle(),
    admin.from('share_events').select('code, kind, device_id, user_id, path, at').eq('code', code).order('at').limit(5000),
  ])
  const link = linkData as LinkRow | null
  const events = (eventData ?? []) as EventRow[]

  // One visitor per browser (or per account where the browser is unknown).
  const visitors = new Map<string, { device: string | null; user: string | null; arrived: string | null; signedIn: string | null; pages: { path: string; at: string }[] }>()
  for (const event of events) {
    const key = event.device_id ?? event.user_id ?? 'unknown'
    const visitor = visitors.get(key) ?? { device: event.device_id, user: null, arrived: null, signedIn: null, pages: [] }
    if (event.user_id) visitor.user = event.user_id
    if (event.kind === 'arrive' && !visitor.arrived) visitor.arrived = event.at
    if (event.kind === 'signin' && !visitor.signedIn) visitor.signedIn = event.at
    if (event.path && event.kind !== 'signin') visitor.pages.push({ path: event.path, at: event.at })
    visitors.set(key, visitor)
  }

  const ids = new Set<string>()
  if (link?.sharer_id) ids.add(link.sharer_id)
  for (const visitor of visitors.values()) if (visitor.user) ids.add(visitor.user)
  const { data: peopleData } = ids.size ? await admin.from('profiles').select('id, display_name, email').in('id', [...ids]) : { data: [] }
  const people = new Map(((peopleData ?? []) as Person[]).map((person) => [person.id, person]))

  // Whole papers the signed-in visitors opened (learning mode or a mock test) since they arrived.
  const userIds = [...visitors.values()].map((visitor) => visitor.user).filter((id): id is string => Boolean(id))
  const firstAt = events[0]?.at ?? link?.created_at ?? new Date(0).toISOString()
  const { data: openData } = userIds.length
    ? await admin
        .from('content_access')
        .select('user_id, opened_at, question_sets(set_code, question_papers(session_date, subjects(name), exam_types(name)))')
        .in('user_id', userIds)
        .gte('opened_at', firstAt)
        .order('opened_at')
        .limit(2000)
    : { data: [] }
  const opens = new Map<string, { label: string; at: string }[]>()
  for (const open of (openData ?? []) as unknown as OpenRow[]) {
    const paper = open.question_sets?.question_papers
    const label = [paper?.subjects?.name, paper?.exam_types?.name, paper?.session_date, open.question_sets?.set_code ? `set ${open.question_sets.set_code}` : null]
      .filter(Boolean)
      .join(', ')
    opens.set(open.user_id, [...(opens.get(open.user_id) ?? []), { label: label || 'A paper', at: open.opened_at }])
  }

  const sharer = link ? personLabel(people, link.sharer_id, link.sharer_device) : null
  const list = [...visitors.values()].sort((a, b) => (a.arrived ?? '').localeCompare(b.arrived ?? ''))

  return (
    <div>
      <p className="mb-3 text-xs">
        <Link href="/admin/shares" className="text-accent hover:underline">All shares</Link>
      </p>
      <h2 className="font-medium text-ink">Who came through this link</h2>
      {link ? (
        <p className="mt-1 text-xs text-ink-muted">
          {sharer?.name}
          {sharer?.detail ? ` (${sharer.detail})` : ''} shared{' '}
          <a href={link.path} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{link.path}</a> through{' '}
          {CHANNEL[link.channel] ?? link.channel} on {when(link.created_at)}. Code {link.code}.
        </p>
      ) : (
        <p className="mt-1 text-xs text-ink-muted">This code is not on record as a share (code {code}); these visits carried it anyway.</p>
      )}

      {list.length === 0 ? (
        <p className="mt-4 text-xs text-ink-muted">Nobody has opened this link yet.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-[3px] border border-rule">
          <table className={TABLE}>
            <thead className={HEAD}>
              <tr>
                {['Visitor', 'Arrived', 'Signed in', 'Pages opened', 'Whole papers opened'].map((head) => (
                  <th key={head} className={`${CELL} font-medium`}>{head}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((visitor) => {
                const who = personLabel(people, visitor.user, visitor.device)
                const papers = visitor.user ? (opens.get(visitor.user) ?? []) : []
                return (
                  <tr key={visitor.device ?? visitor.user ?? 'unknown'} className="border-t border-rule">
                    <td className={CELL}>
                      <span className="text-ink">{who.name}</span>
                      {who.detail ? <span className="block text-ink-faint">{who.detail}</span> : null}
                    </td>
                    <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{visitor.arrived ? when(visitor.arrived) : '–'}</td>
                    <td className={`${CELL} whitespace-nowrap`}>{visitor.signedIn ? when(visitor.signedIn) : visitor.user ? 'Yes' : 'No'}</td>
                    <td className={CELL}>
                      <ul className="flex flex-col gap-0.5">
                        {visitor.pages.map((page) => (
                          <li key={`${page.path}-${page.at}`} className="break-all">
                            <span className="text-ink-faint">{when(page.at)}</span> {page.path}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className={CELL}>
                      {papers.length ? (
                        <ul className="flex flex-col gap-0.5">
                          {papers.map((paper) => (
                            <li key={`${paper.label}-${paper.at}`}>
                              <span className="text-ink-faint">{when(paper.at)}</span> {paper.label}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-ink-faint">{visitor.user ? 'None yet' : 'Only after signing in'}</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
