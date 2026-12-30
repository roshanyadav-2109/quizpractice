import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { duration, percent } from '@/lib/sponsor/words'
import { allSponsors, sponsorById, type SponsorPlace } from '@/lib/sponsors'

export const dynamic = 'force-dynamic'

type SearchParams = Promise<{ sponsor?: string; show?: string; person?: string }>

interface Cut {
  label: string | null
  views: number
  saw: number
  clicks: number
  clicked: number
  returned: number
  closed: number
}

interface Report {
  since: string | null
  totals: Cut | null
  signed_in_clicked: number
  median_away_s: number | null
  median_to_click_s: number | null
  days: Cut[]
  places: Cut[]
  screens: Cut[]
}

interface PersonRow {
  person: string
  uid: string | null
  name: string | null
  email: string | null
  staff: boolean
  saw_at: string | null
  views: number
  clicks: number
  clicked_at: string | null
  click_place: string | null
  away_s: number | null
  closes: number
  screens: string
  last_at: string
}

interface EventRow {
  id: number
  kind: 'view' | 'click' | 'return' | 'close'
  place: string
  path: string | null
  screen: string
  away_s: number | null
  at: string
}

const PLACE: Record<SponsorPlace, string> = {
  'home-top': 'Home, top',
  'home-large': 'Home, lower banner',
  'home-row': 'Home, sponsor row',
  'papers-top': 'Papers list, top',
  'exam-top': 'Exam page, top',
  'papers-card': 'Papers list, card',
  'paper-side': 'Paper page, side',
  'paper-between': 'Paper page, between questions',
  'solve-side': 'While solving, side',
  'solve-under': 'While solving, under the question',
}
const placeName = (place: string | null) => PLACE[place as SponsorPlace] ?? place ?? ''

const DID: Record<EventRow['kind'], string> = {
  view: 'Saw the ad',
  click: 'Clicked, went to the event page',
  return: 'Came back to Quiz Space',
  close: 'Closed the ad',
}

const SHOW = [
  { key: 'clicked', label: 'Clicked' },
  { key: 'returned', label: 'Clicked and came back' },
  { key: 'closed', label: 'Closed it' },
  { key: 'saw', label: 'Everyone who saw it' },
] as const

const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Kolkata' })
const dayName = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const at = (iso: string | null) => (iso ? when.format(new Date(iso)) : '')

const TABLE = 'w-full min-w-[760px] text-left text-xs'
const HEAD = 'bg-surface-2 text-ink-muted'
const CELL = 'px-3 py-2 align-top'
const PERSON = /^(browser:|unknown:)?[0-9a-f-]{1,64}$/i

/**
 * Our advertisers' ads, person by person (supabase/migrations/0087_sponsor_events.sql): who saw one, who clicked it, who
 * closed it, and who came back from the advertiser's site and after how long. Admins only: it names people.
 */
export default async function SponsorsPage({ searchParams }: { searchParams: SearchParams }) {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') redirect('/admin')
  const params = await searchParams
  const sponsor = sponsorById(params.sponsor ?? '') ?? allSponsors()[0]
  if (!sponsor) return <p className="text-sm text-ink-muted">No sponsor has been added yet.</p>
  if (params.person && PERSON.test(params.person)) return <PersonDetail sponsor={sponsor.id} name={sponsor.name} person={params.person} />

  const show = SHOW.find((item) => item.key === params.show)?.key ?? 'clicked'
  const admin = createAdminClient()
  const [reportAnswer, peopleAnswer] = await Promise.all([
    admin.rpc('sponsor_report', { p_sponsor: sponsor.id }),
    admin.rpc('sponsor_people', { p_sponsor: sponsor.id, p_show: show }),
  ])
  const error = reportAnswer.error ?? peopleAnswer.error
  if (error) {
    console.error(`admin sponsors: ${error.message}`)
    return <p className="text-sm text-ink-muted">The numbers could not be read. Load the page again in a moment.</p>
  }
  const report = reportAnswer.data as Report
  const people = (peopleAnswer.data ?? []) as PersonRow[]
  const total = report.totals ?? { label: null, views: 0, saw: 0, clicks: 0, clicked: 0, returned: 0, closed: 0 }
  const link = (query: Record<string, string>) => `/admin/sponsors?${new URLSearchParams({ sponsor: sponsor.id, ...query })}`

  const figures = [
    { label: 'People who saw it', value: total.saw, detail: `${total.views} views` },
    { label: 'People who clicked', value: total.clicked, detail: `${total.clicks} clicks, ${report.signed_in_clicked} people signed in` },
    { label: 'Out of 100 who saw it', value: percent(total.clicked, total.saw), detail: 'clicked' },
    { label: 'Came back after', value: duration(report.median_away_s), detail: `typical, ${total.returned} people came back` },
    { label: 'First view to click', value: duration(report.median_to_click_s), detail: 'typical' },
    { label: 'Closed it', value: total.closed, detail: 'people, inside papers' },
  ]

  return (
    <div>
      <div className="mb-4">
        <h2 className="font-medium text-ink">{sponsor.name}</h2>
        <p className="text-xs text-ink-muted">
          {report.since ? `Recorded since ${at(report.since)}.` : 'Nothing recorded yet.'} Staff accounts are left out of the
          numbers. Whether someone went on to register is known only to the organisers: their site is not ours.
        </p>
        {allSponsors().length > 1 ? (
          <p className="mt-1 flex flex-wrap gap-3 text-xs">
            {allSponsors().map((item) => (
              <Link key={item.id} href={`/admin/sponsors?sponsor=${item.id}`} className={item.id === sponsor.id ? 'text-ink' : 'text-accent hover:underline'}>
                {item.name}
              </Link>
            ))}
          </p>
        ) : null}
      </div>

      <dl className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {figures.map((figure) => (
          <div key={figure.label} className="rounded-[4px] border border-rule p-3">
            <dt className="text-xs text-ink-muted">{figure.label}</dt>
            <dd className="mt-1 text-lg font-medium text-ink tabular-nums">{figure.value}</dd>
            <dd className="text-xs text-ink-muted">{figure.detail}</dd>
          </div>
        ))}
      </dl>

      <CutTable title="Day by day" first="Day" rows={report.days} name={(label) => dayName.format(new Date(`${label}T00:00:00Z`))} />
      <CutTable title="By place" first="Where the ad was" rows={report.places} name={placeName} />
      <CutTable title="By device" first="Device" rows={report.screens} name={(label) => label.charAt(0).toUpperCase() + label.slice(1)} />

      <section>
        <div className="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h3 className="text-sm font-medium text-ink">People</h3>
          <nav aria-label="Which people" className="flex flex-wrap gap-3 text-xs">
            {SHOW.map((item) => (
              <Link key={item.key} href={link({ show: item.key })} aria-current={item.key === show ? 'page' : undefined} className={item.key === show ? 'text-ink underline underline-offset-4' : 'text-accent hover:underline'}>
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="overflow-x-auto rounded-[4px] border border-rule">
          <table className={TABLE}>
            <thead className={HEAD}>
              <tr>
                {['Who', 'First saw it', 'Times seen', 'First click', 'Where they clicked', 'Clicks', 'Away for', 'Device', ''].map((label) => (
                  <th key={label} className={`${CELL} font-medium`}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.length === 0 ? (
                <tr><td colSpan={9} className={`${CELL} text-ink-muted`}>Nobody yet.</td></tr>
              ) : (
                people.map((row) => (
                  <tr key={row.person} className="border-t border-rule">
                    <td className={CELL}><Who name={row.name} email={row.email} person={row.person} staff={row.staff} /></td>
                    <td className={`${CELL} whitespace-nowrap`}>{at(row.saw_at)}</td>
                    <td className={`${CELL} tabular-nums`}>{row.views}</td>
                    <td className={`${CELL} whitespace-nowrap`}>{at(row.clicked_at)}</td>
                    <td className={CELL}>{placeName(row.click_place)}</td>
                    <td className={`${CELL} tabular-nums`}>{row.clicks}</td>
                    <td className={`${CELL} whitespace-nowrap`}>{row.away_s === null ? '' : duration(row.away_s)}</td>
                    <td className={CELL}>{row.screens}</td>
                    <td className={CELL}><Link href={link({ person: row.person })} className="whitespace-nowrap text-accent hover:underline">Start to end</Link></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {people.length === 500 ? <p className="mt-1 text-xs text-ink-muted">The latest 500 are shown.</p> : null}
      </section>
    </div>
  )
}

function Who({ name, email, person, staff }: { name: string | null; email: string | null; person: string; staff: boolean }) {
  const browser = person.startsWith('browser:') ? `browser ${person.slice(8, 16)}` : null
  return (
    <>
      <span className="block text-ink">{name ?? email ?? 'Not signed in'}{staff ? ' (staff)' : ''}</span>
      <span className="block text-ink-muted">{email ?? browser}</span>
    </>
  )
}

function CutTable({ title, first, rows, name }: { title: string; first: string; rows: Cut[]; name: (label: string) => string }) {
  if (rows.length === 0) return null
  return (
    <section className="mb-6">
      <h3 className="mb-2 text-sm font-medium text-ink">{title}</h3>
      <div className="overflow-x-auto rounded-[4px] border border-rule">
        <table className={TABLE}>
          <thead className={HEAD}>
            <tr>
              {[first, 'People who saw it', 'Views', 'People who clicked', 'Clicks', 'Out of 100', 'Came back', 'Closed it'].map((label) => (
                <th key={label} className={`${CELL} font-medium`}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-rule">
                <td className={`${CELL} text-ink`}>{name(row.label ?? '')}</td>
                <td className={CELL}>{row.saw}</td>
                <td className={CELL}>{row.views}</td>
                <td className={CELL}>{row.clicked}</td>
                <td className={CELL}>{row.clicks}</td>
                <td className={CELL}>{percent(row.clicked, row.saw)}</td>
                <td className={CELL}>{row.returned}</td>
                <td className={CELL}>{row.closed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** One person with one ad, from the first time they saw it to the last thing they did. */
async function PersonDetail({ sponsor, name, person }: { sponsor: string; name: string; person: string }) {
  const admin = createAdminClient()
  const [column, value] = person.startsWith('browser:') ? ['device_id', person.slice(8)] : person.startsWith('unknown:') ? ['id', person.slice(8)] : ['user_id', person]
  let query = admin.from('sponsor_events').select('id, kind, place, path, screen, away_s, at').eq('sponsor', sponsor).eq(column, value)
  // A browser's own list leaves out what already belongs to an account.
  if (column === 'device_id') query = query.is('user_id', null)
  const [{ data, error }, account, source] = await Promise.all([
    query.order('at').order('id').limit(1000),
    column === 'user_id' ? admin.from('profiles').select('display_name, email, role, created_at').eq('id', value).maybeSingle() : null,
    column === 'user_id' ? admin.from('signup_sources').select('value').eq('user_id', value).limit(1).maybeSingle() : null,
  ])
  if (error) console.error(`admin sponsors: ${error.message}`)
  const events = (data ?? []) as EventRow[]
  const who = account?.data as { display_name: string | null; email: string | null; role: string; created_at: string } | null | undefined

  return (
    <div>
      <p className="mb-3 text-xs"><Link href={`/admin/sponsors?sponsor=${sponsor}`} className="text-accent hover:underline">Everyone</Link></p>
      <h2 className="font-medium text-ink">{who?.display_name ?? who?.email ?? 'Not signed in'}</h2>
      <p className="mb-4 text-xs text-ink-muted">
        {who
          ? [who.email, `joined ${at(who.created_at)}`, source?.data ? `came from ${(source.data as { value: string }).value}` : null, who.role === 'student' ? null : 'staff'].filter(Boolean).join(' · ')
          : `browser ${value.slice(0, 8)}: no name is known until this browser signs in`}
      </p>
      <h3 className="mb-2 text-sm font-medium text-ink">{name}, start to end</h3>
      <div className="overflow-x-auto rounded-[4px] border border-rule">
        <table className={TABLE}>
          <thead className={HEAD}>
            <tr>
              {['When', 'After', 'What they did', 'Where the ad was', 'Page', 'Device'].map((label) => (
                <th key={label} className={`${CELL} font-medium`}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {events.length === 0 ? (
              <tr><td colSpan={6} className={`${CELL} text-ink-muted`}>Nothing recorded.</td></tr>
            ) : (
              events.map((event, index) => (
                <tr key={event.id} className="border-t border-rule">
                  <td className={`${CELL} whitespace-nowrap`}>{at(event.at)}</td>
                  <td className={`${CELL} whitespace-nowrap text-ink-muted`}>
                    {index === 0 ? '' : duration((Date.parse(event.at) - Date.parse(events[index - 1].at)) / 1000)}
                  </td>
                  <td className={`${CELL} ${event.kind === 'click' ? 'font-medium text-ink' : ''}`}>
                    {DID[event.kind]}{event.kind === 'return' && event.away_s !== null ? `, away for ${duration(event.away_s)}` : ''}
                  </td>
                  <td className={CELL}>{placeName(event.place)}</td>
                  <td className={`${CELL} max-w-[20rem] break-all`}>{event.path}</td>
                  <td className={CELL}>{event.screen}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
