import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { STATIONS } from '@/lib/music/stations'

export const dynamic = 'force-dynamic'

type SearchParams = Promise<{ user?: string; range?: string }>

interface Play {
  user_id: string
  name: string | null
  email: string | null
  video_id: string
  title: string | null
  channel: string | null
  source: 'station' | 'search' | 'popular' | 'up-next' | 'link'
  station: string | null
  query?: string | null
  started_at: string
  last_at?: string
  seconds: number
  ended?: 'finished' | 'skipped' | 'stopped' | 'left' | null
  mode: string | null
  device?: string | null
  paper: string | null
  /** Not ended, and not reported for over 6 minutes. */
  quiet?: boolean
}

interface Person {
  display_name: string | null
  email: string | null
}

interface Report {
  totals: { plays: number; listeners: number; seconds: number; songs: number; searches: number; now: number }
  now: Play[]
  students: {
    user_id: string
    name: string | null
    email: string | null
    plays: number
    seconds: number
    songs: number
    days: number
    first_at: string
    last_at: string
    top_song: string | null
  }[]
  songs: { video_id: string; title: string | null; channel: string | null; plays: number; listeners: number; seconds: number; skipped: number }[]
  sources: { source: Play['source']; station: string | null; plays: number; listeners: number; seconds: number }[]
  hours: { hour: number; plays: number; seconds: number }[]
  modes: { mode: string; device: string; plays: number; listeners: number; seconds: number }[]
  queries: { query: string; times: number; people: number; last_at: string }[]
  searches: { searched_at: string; query: string; mode: string | null; name: string | null; email: string | null; user_id: string }[]
  recent: Play[]
}

const RANGES: { key: string; label: string; days: number | null }[] = [
  { key: '1', label: 'Today', days: 1 },
  { key: '7', label: '7 days', days: 7 },
  { key: '30', label: '30 days', days: 30 },
  { key: 'all', label: 'All time', days: null },
]

const STATION_NAME = new Map(STATIONS.map((station) => [station.id, station.name]))

const MODE: Record<string, string> = {
  exam: 'Exam',
  learning: 'Learning',
  review: 'Answers review',
  mistakes: 'Mistake practice',
  unknown: 'Unknown',
}

const ENDED: Record<string, string> = {
  finished: 'Played to the end',
  skipped: 'Skipped',
  stopped: 'Stopped',
  left: 'Left the screen',
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })

/** Seconds as "1 h 05 m", "3 m 20 s" or "45 s". */
function span(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  if (hours) return `${hours} h ${String(minutes).padStart(2, '0')} m`
  if (minutes) return `${minutes} m ${String(whole % 60).padStart(2, '0')} s`
  return `${whole} s`
}

function chosen(play: Pick<Play, 'source' | 'station' | 'query'>): string {
  if (play.source === 'station') return `Station: ${STATION_NAME.get(play.station ?? '') ?? play.station ?? 'unknown'}`
  if (play.source === 'search') return `Search: “${play.query ?? ''}”`
  if (play.source === 'up-next') return play.query ? `Played on after “${play.query}”` : 'Played on from the popular list'
  if (play.source === 'popular') return 'Popular list'
  return 'Pasted link'
}

/** The start of today in India, or so many days back from now. */
function since(days: number | null): string {
  if (days === null) return '2000-01-01T00:00:00Z'
  if (days === 1) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    return new Date(`${today}T00:00:00+05:30`).toISOString()
  }
  return new Date(Date.now() - days * 86_400_000).toISOString()
}

const TABLE = 'w-full min-w-[760px] text-left text-xs'
const HEAD = 'bg-surface-2 text-ink-muted'
const CELL = 'px-3 py-2 align-top'
const H3 = 'mb-2 text-[0.8125rem] font-medium text-ink'
const BOX = 'mb-6 overflow-x-auto rounded-[3px] border border-rule'

function Who({ name, email, id, range }: { name: string | null; email: string | null; id: string; range: string }) {
  return (
    <>
      <Link href={`/admin/music?user=${id}&range=${range}`} className="text-ink hover:underline">
        {name ?? email ?? 'An account'}
      </Link>
      {email ? <span className="block text-ink-faint">{email}</span> : null}
    </>
  )
}

function Song({ id, title, channel }: { id: string; title: string | null; channel: string | null }) {
  return (
    <>
      <a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
        {title ?? id}
      </a>
      {channel ? <span className="block text-ink-faint">{channel}</span> : null}
    </>
  )
}

function Head({ cells }: { cells: string[] }) {
  return (
    <thead className={HEAD}>
      <tr>
        {cells.map((head) => (
          <th key={head} className={`${CELL} font-medium`}>
            {head}
          </th>
        ))}
      </tr>
    </thead>
  )
}

/**
 * The study-music record (supabase/migrations/0070_music_listening.sql, src/lib/music/listening.ts): who listened to
 * what, when, for how long, on which paper and screen, how each song ended, and what they searched for. Admins only:
 * it names people.
 */
export default async function MusicPage({ searchParams }: { searchParams: SearchParams }) {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') redirect('/admin')
  const { user: rawUser, range: rawRange } = await searchParams
  const user = rawUser && /^[0-9a-f-]{36}$/i.test(rawUser) ? rawUser : null
  const range = RANGES.find((entry) => entry.key === rawRange) ?? RANGES[1]

  const admin = createAdminClient()
  const { data, error } = await admin.rpc('music_report', { p_since: since(range.days), p_user: user })
  if (error) console.error(`admin music: ${error.message}`)
  const report = data as Report | null

  let person: Person | null = null
  if (user) {
    const { data: row } = await admin.from('profiles').select('display_name, email').eq('id', user).maybeSingle()
    person = (row as Person | null) ?? null
  }

  const here = (next: { user?: string | null; range?: string }) => {
    const params = new URLSearchParams()
    const who = next.user === undefined ? user : next.user
    if (who) params.set('user', who)
    params.set('range', next.range ?? range.key)
    return `/admin/music?${params}`
  }

  const totals = report?.totals ?? { plays: 0, listeners: 0, seconds: 0, songs: 0, searches: 0, now: 0 }
  const busiestHour = Math.max(1, ...(report?.hours ?? []).map((hour) => hour.seconds))

  return (
    <div>
      <div className="mb-4">
        <h2 className="font-medium text-ink">Music</h2>
        <p className="text-xs text-ink-muted">
          What students play in the study-music player: who, which song, when, for how long, on which paper, how each song
          ended, and what they searched for. Times are India time. A playing song is reported every 5 minutes, so the last few
          minutes may not be here yet.
        </p>
        {user ? (
          <p className="mt-1 text-xs">
            Showing <span className="font-medium text-ink">{person?.display_name ?? person?.email ?? 'one student'}</span>
            {person?.email ? <span className="text-ink-faint"> ({person.email})</span> : null}.{' '}
            <Link href={here({ user: null })} className="text-accent hover:underline">
              Show everyone
            </Link>
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {RANGES.map((entry) => (
            <Link
              key={entry.key}
              href={here({ range: entry.key })}
              className={`rounded-full border px-2.5 py-1 text-xs ${entry.key === range.key ? 'border-ink text-ink' : 'border-rule text-ink-muted hover:text-ink'}`}
            >
              {entry.label}
            </Link>
          ))}
        </div>
      </div>

      {error ? <p className="mb-4 text-xs text-incorrect">The record could not be read: {error.message}</p> : null}

      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ['Listening now', String(totals.now)],
          ['Listeners', String(totals.listeners)],
          ['Listening time', span(totals.seconds)],
          ['Songs played', String(totals.plays)],
          ['Different songs', String(totals.songs)],
          ['Searches', String(totals.searches)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-[3px] border border-rule px-3 py-2">
            <p className="text-xs text-ink-muted">{label}</p>
            <p className="font-mono text-ink">{value}</p>
          </div>
        ))}
      </div>

      {report && report.now.length > 0 ? (
        <>
          <h3 className={H3}>Listening now</h3>
          <div className={BOX}>
            <table className={TABLE}>
              <Head cells={['Student', 'Song', 'How chosen', 'Began', 'Listened so far', 'Where']} />
              <tbody>
                {report.now.map((play) => (
                  <tr key={`${play.user_id}-${play.started_at}`} className="border-t border-rule">
                    <td className={CELL}><Who name={play.name} email={play.email} id={play.user_id} range={range.key} /></td>
                    <td className={CELL}><Song id={play.video_id} title={play.title} channel={play.channel} /></td>
                    <td className={CELL}>{chosen(play)}</td>
                    <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(play.started_at)}</td>
                    <td className={`${CELL} font-mono`}>{span(play.seconds)}</td>
                    <td className={CELL}>
                      {MODE[play.mode ?? 'unknown']}
                      {play.paper ? <span className="block text-ink-faint">{play.paper}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {!report || totals.plays + totals.searches === 0 ? (
        <p className="text-xs text-ink-muted">Nothing played or searched in this time yet.</p>
      ) : (
        <>
          {user ? null : (
            <>
              <h3 className={H3}>Students, most listening first</h3>
              <div className={BOX}>
                <table className={TABLE}>
                  <Head cells={['Student', 'Listening time', 'Songs played', 'Different songs', 'Days', 'Most played', 'First', 'Last']} />
                  <tbody>
                    {report.students.map((row) => (
                      <tr key={row.user_id} className="border-t border-rule">
                        <td className={CELL}><Who name={row.name} email={row.email} id={row.user_id} range={range.key} /></td>
                        <td className={`${CELL} font-mono`}>{span(row.seconds)}</td>
                        <td className={`${CELL} font-mono`}>{row.plays}</td>
                        <td className={`${CELL} font-mono`}>{row.songs}</td>
                        <td className={`${CELL} font-mono`}>{row.days}</td>
                        <td className={CELL}>{row.top_song ?? ''}</td>
                        <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(row.first_at)}</td>
                        <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(row.last_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <h3 className={H3}>Songs, most played first</h3>
          <div className={BOX}>
            <table className={TABLE}>
              <Head cells={['Song', 'Times played', 'Listeners', 'Listening time', 'Skipped']} />
              <tbody>
                {report.songs.map((song) => (
                  <tr key={song.video_id} className="border-t border-rule">
                    <td className={CELL}><Song id={song.video_id} title={song.title} channel={song.channel} /></td>
                    <td className={`${CELL} font-mono`}>{song.plays}</td>
                    <td className={`${CELL} font-mono`}>{song.listeners}</td>
                    <td className={`${CELL} font-mono`}>{span(song.seconds)}</td>
                    <td className={`${CELL} font-mono`}>{song.skipped}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid gap-x-4 lg:grid-cols-2">
            <div>
              <h3 className={H3}>How songs are chosen</h3>
              <div className={BOX}>
                <table className="w-full text-left text-xs">
                  <Head cells={['Chosen by', 'Songs', 'Listeners', 'Time']} />
                  <tbody>
                    {report.sources.map((row) => (
                      <tr key={`${row.source}-${row.station ?? ''}`} className="border-t border-rule">
                        <td className={CELL}>{row.source === 'search' ? 'Search' : row.source === 'up-next' ? 'Played on after a pick' : chosen(row)}</td>
                        <td className={`${CELL} font-mono`}>{row.plays}</td>
                        <td className={`${CELL} font-mono`}>{row.listeners}</td>
                        <td className={`${CELL} font-mono`}>{span(row.seconds)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3 className={H3}>Where they listen</h3>
              <div className={BOX}>
                <table className="w-full text-left text-xs">
                  <Head cells={['Screen', 'Device', 'Songs', 'Listeners', 'Time']} />
                  <tbody>
                    {report.modes.map((row) => (
                      <tr key={`${row.mode}-${row.device}`} className="border-t border-rule">
                        <td className={CELL}>{MODE[row.mode] ?? row.mode}</td>
                        <td className={CELL}>{row.device}</td>
                        <td className={`${CELL} font-mono`}>{row.plays}</td>
                        <td className={`${CELL} font-mono`}>{row.listeners}</td>
                        <td className={`${CELL} font-mono`}>{span(row.seconds)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className={H3}>When they listen (hour of the day)</h3>
              <div className={BOX}>
                <table className="w-full text-left text-xs">
                  <Head cells={['Hour', 'Songs', 'Time', '']} />
                  <tbody>
                    {report.hours.map((row) => (
                      <tr key={row.hour} className="border-t border-rule">
                        <td className={`${CELL} whitespace-nowrap font-mono`}>
                          {String(row.hour).padStart(2, '0')}:00–{String(row.hour).padStart(2, '0')}:59
                        </td>
                        <td className={`${CELL} font-mono`}>{row.plays}</td>
                        <td className={`${CELL} whitespace-nowrap font-mono`}>{span(row.seconds)}</td>
                        <td className={`${CELL} w-1/2`}>
                          <div className="h-2 rounded-full bg-accent" style={{ width: `${(row.seconds / busiestHour) * 100}%` }} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {report.queries.length > 0 ? (
            <div className="grid gap-x-4 lg:grid-cols-2">
              <div>
                <h3 className={H3}>What they search for</h3>
                <div className={BOX}>
                  <table className="w-full text-left text-xs">
                    <Head cells={['Search', 'Times', 'People', 'Last']} />
                    <tbody>
                      {report.queries.map((row) => (
                        <tr key={row.query} className="border-t border-rule">
                          <td className={CELL}>{row.query}</td>
                          <td className={`${CELL} font-mono`}>{row.times}</td>
                          <td className={`${CELL} font-mono`}>{row.people}</td>
                          <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(row.last_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <h3 className={H3}>Searches, newest first</h3>
                <div className={BOX}>
                  <table className="w-full text-left text-xs">
                    <Head cells={['When', 'Student', 'Search', 'Screen']} />
                    <tbody>
                      {report.searches.map((row, at) => (
                        <tr key={`${row.searched_at}-${at}`} className="border-t border-rule">
                          <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(row.searched_at)}</td>
                          <td className={CELL}><Who name={row.name} email={row.email} id={row.user_id} range={range.key} /></td>
                          <td className={CELL}>{row.query}</td>
                          <td className={CELL}>{MODE[row.mode ?? 'unknown']}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}

          <h3 className={H3}>Every song played, newest first</h3>
          <div className={BOX}>
            <table className={TABLE}>
              <Head cells={['Began', 'Student', 'Song', 'How chosen', 'Listened', 'How it ended', 'Where', 'Device']} />
              <tbody>
                {report.recent.map((play) => (
                  <tr key={`${play.user_id}-${play.started_at}-${play.video_id}`} className="border-t border-rule">
                    <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(play.started_at)}</td>
                    <td className={CELL}><Who name={play.name} email={play.email} id={play.user_id} range={range.key} /></td>
                    <td className={CELL}><Song id={play.video_id} title={play.title} channel={play.channel} /></td>
                    <td className={CELL}>{chosen(play)}</td>
                    <td className={`${CELL} whitespace-nowrap font-mono`}>{span(play.seconds)}</td>
                    <td className={CELL}>{play.ended ? ENDED[play.ended] : play.quiet ? 'No end reported' : 'Still playing'}</td>
                    <td className={CELL}>
                      {MODE[play.mode ?? 'unknown']}
                      {play.paper ? <span className="block text-ink-faint">{play.paper}</span> : null}
                    </td>
                    <td className={CELL}>{play.device ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
