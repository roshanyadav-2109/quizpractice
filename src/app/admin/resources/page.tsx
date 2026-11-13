import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getBrowseTree } from '@/lib/queries'
import { ResourceForm, RemoveResource, type Branch } from './ResourceForm'

export const dynamic = 'force-dynamic'

const CELL = 'px-3 py-2 align-top'

interface Row {
  id: string
  subject_id: string
  title: string
  url: string | null
  file_name: string | null
  file_bytes: number | null
  exam_type: { name: string } | null
}

interface OpenRow {
  id: number
  resource_id: string
  user_id: string | null
  action: 'open' | 'download'
  path: string | null
  at: string
}

const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

/**
 * Study resources (src/lib/resources.ts): PDFs or links attached to a subject, for one exam or every exam. Students see
 * them in the left rail of the practice screen: a paper shows its subject's resources for its exam and for every exam,
 * a week-wise paper all of its subject's.
 */
export default async function ResourcesPage({ searchParams }: { searchParams: Promise<{ resource?: string; user?: string }> }) {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') redirect('/admin')
  const { resource, user } = await searchParams
  const uuid = /^[0-9a-f-]{36}$/i

  const admin = createAdminClient()
  // Who opened what (0080_resource_opens.sql), newest first: one resource or one account when asked.
  let opensQuery = admin.from('resource_opens').select('id, resource_id, user_id, action, path, at').order('at', { ascending: false }).limit(5000)
  if (resource && uuid.test(resource)) opensQuery = opensQuery.eq('resource_id', resource)
  if (user && uuid.test(user)) opensQuery = opensQuery.eq('user_id', user)
  const [tree, examsResult, rowsResult, opensResult] = await Promise.all([
    getBrowseTree(),
    admin.from('exam_types').select('id, name, slug').eq('is_active', true).order('sort_order'),
    admin
      .from('resources')
      .select('id, subject_id, title, url, file_name, file_bytes, exam_type:exam_types(name)')
      .order('created_at', { ascending: false }),
    opensQuery,
  ])
  const branches: Branch[] = tree.map((program) => ({
    id: program.id,
    name: program.name,
    levels: program.levels.map((level) => ({
      id: level.id,
      name: level.name,
      subjects: level.subjects.map((subject) => ({ id: subject.id, name: subject.name })),
    })),
  }))
  const subjectName = new Map<string, string>()
  for (const branch of branches) for (const level of branch.levels) for (const subject of level.subjects) subjectName.set(subject.id, subject.name)
  const exams = ((examsResult.data ?? []) as { id: string; name: string; slug: string }[]).filter(
    (exam) => exam.slug !== 'weekwise-practice' && exam.slug !== 'important-questions',
  )
  const rows = (rowsResult.data ?? []) as unknown as Row[]
  if (opensResult.error) console.error(`admin resources: ${opensResult.error.message}`)
  const opens = (opensResult.data ?? []) as OpenRow[]
  const filtered = Boolean(resource || user)

  // Per resource: opens, downloads, different accounts, last time.
  const counts = new Map<string, { opens: number; downloads: number; accounts: Set<string>; last: string }>()
  for (const open of opens) {
    const count = counts.get(open.resource_id) ?? { opens: 0, downloads: 0, accounts: new Set<string>(), last: open.at }
    if (open.action === 'open') count.opens += 1
    else count.downloads += 1
    if (open.user_id) count.accounts.add(open.user_id)
    counts.set(open.resource_id, count)
  }
  const title = new Map(rows.map((row) => [row.id, row.title]))
  const recent = opens.slice(0, 300)
  const userIds = [...new Set(recent.map((open) => open.user_id).filter((id): id is string => Boolean(id)))]
  const { data: people } = userIds.length ? await admin.from('profiles').select('id, email').in('id', userIds) : { data: [] }
  const email = new Map(((people ?? []) as { id: string; email: string | null }[]).map((person) => [person.id, person.email]))
  const since = (days: number) => opens.filter((open) => Date.parse(open.at) >= Date.now() - days * 24 * 3600_000)

  return (
    <div>
      <div className="mb-4">
        <h2 className="font-medium text-ink">Resources</h2>
        <p className="text-xs text-ink-muted">
          PDFs students open from the left rail of the practice screen. A paper shows its subject&rsquo;s resources for its own exam
          and those for every exam; a week-wise paper shows all of its subject&rsquo;s. Important questions count as their exam
          (Quiz 1, Qualifier), and Quiz 1 and Qualifier share their material: attach it to either one.
        </p>
      </div>

      <ResourceForm branches={branches} exams={exams} />

      <h3 className="mt-6 mb-2 text-[0.8125rem] font-medium text-ink">Who opens them</h3>
      {filtered ? (
        <p className="mb-2 text-xs">
          Showing {resource ? 'one resource' : 'one account'}.{' '}
          <Link href="/admin/resources" className="text-accent hover:underline">
            Show everyone
          </Link>
        </p>
      ) : null}
      <dl className="mb-4 grid grid-cols-2 divide-x divide-y divide-rule rounded-[3px] border border-rule text-center sm:grid-cols-4">
        {[
          ['Opened, last 24 hours', since(1).length],
          ['Opened, last 7 days', since(7).length],
          ['Accounts, last 7 days', new Set(since(7).map((open) => open.user_id).filter(Boolean)).size],
          [filtered ? 'Opened, shown' : 'Opened, all time', opens.length],
        ].map(([label, value]) => (
          <div key={label} className="px-3 py-3">
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="mt-0.5 text-lg text-ink tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {recent.length === 0 ? (
        <p className="text-xs text-ink-muted">Nobody has opened a resource yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-[3px] border border-rule">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-surface-2 text-ink-muted">
              <tr>
                {['When', 'Account', 'Resource', 'Opened or downloaded', 'From the paper'].map((head) => (
                  <th key={head} className={`${CELL} font-medium`}>
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {recent.map((open) => (
                <tr key={open.id}>
                  <td className={`${CELL} whitespace-nowrap`}>{when.format(new Date(open.at))}</td>
                  <td className={CELL}>
                    {open.user_id ? (
                      <Link href={`/admin/resources?user=${open.user_id}`} className="text-ink hover:underline">
                        {email.get(open.user_id) ?? open.user_id}
                      </Link>
                    ) : (
                      <span className="text-ink-muted">Not signed in</span>
                    )}
                  </td>
                  <td className={CELL}>
                    <Link href={`/admin/resources?resource=${open.resource_id}`} className="text-ink hover:underline">
                      {title.get(open.resource_id) ?? 'A removed resource'}
                    </Link>
                  </td>
                  <td className={CELL}>{open.action === 'open' ? 'Opened' : 'Downloaded'}</td>
                  <td className={`${CELL} break-all text-ink-muted`}>
                    {open.path ? (
                      <Link href={open.path} className="hover:underline">
                        {open.path}
                      </Link>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {opens.length > recent.length ? <p className="mt-2 text-xs text-ink-muted">The newest 300 of {opens.length} shown.</p> : null}

      <h3 className="mt-6 mb-2 text-[0.8125rem] font-medium text-ink">Attached</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-ink-muted">None yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-[3px] border border-rule">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="bg-surface-2 text-ink-muted">
              <tr>
                {['Subject', 'For', 'Title', 'File', 'Opened', 'Downloaded', 'Accounts', 'Last opened', ''].map((head) => (
                  <th key={head} className={`${CELL} font-medium`}>
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className={CELL}>{subjectName.get(row.subject_id) ?? 'Removed subject'}</td>
                  <td className={CELL}>{row.exam_type?.name ?? 'Every exam'}</td>
                  <td className={CELL}>
                    <a
                      href={row.file_name ? `/api/resources/${row.id}` : (row.url ?? '#')}
                      target="_blank"
                      rel="noreferrer"
                      className="underline-offset-2 hover:underline"
                    >
                      {row.title}
                    </a>
                  </td>
                  <td className={`${CELL} text-ink-muted`}>
                    {row.file_name ? `${row.file_name} (${((row.file_bytes ?? 0) / 1048576).toFixed(1)} MB)` : 'Link'}
                  </td>
                  <td className={`${CELL} font-mono`}>{counts.get(row.id)?.opens ?? 0}</td>
                  <td className={`${CELL} font-mono`}>{counts.get(row.id)?.downloads ?? 0}</td>
                  <td className={`${CELL} font-mono`}>
                    {counts.has(row.id) ? (
                      <Link href={`/admin/resources?resource=${row.id}`} className="hover:underline">
                        {counts.get(row.id)?.accounts.size}
                      </Link>
                    ) : (
                      0
                    )}
                  </td>
                  <td className={`${CELL} whitespace-nowrap`}>{counts.has(row.id) ? when.format(new Date(counts.get(row.id)?.last ?? '')) : ''}</td>
                  <td className={CELL}>
                    <RemoveResource id={row.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
