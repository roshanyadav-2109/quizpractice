import Link from 'next/link'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { ROUTES } from '@/lib/teach/contracts'

export const dynamic = 'force-dynamic'

type SearchParams = Promise<{ teacher?: string; range?: string }>

type Action =
  | 'created'
  | 'edited'
  | 'submitted'
  | 'withdrawn'
  | 'approved'
  | 'rejected'
  | 'unpublished'
  | 'deleted'
  | 'linked'
  | 'unlinked'

interface Report {
  now: {
    live_written: number
    live_video: number
    review_written: number
    review_video: number
    draft_written: number
    draft_video: number
    rejected_written: number
    rejected_video: number
    live_imported: number
    live_by_teachers: number
    /** Live copies of explanations on linked questions (0074), not counted above. */
    live_linked_copies: number
    questions_linked: number
    oldest_review: string | null
    oldest_review_hours: number | null
    questions_published: number
    questions_with_any: number
    questions_with_written: number
    questions_with_video: number
  }
  activity: Partial<Record<Action, { written: number; video: number }>>
  days: {
    day: string
    created_w: number
    created_v: number
    submitted_w: number
    submitted_v: number
    approved_w: number
    approved_v: number
    rejected: number
    edited: number
    deleted: number
    linked: number
    teachers: number
  }[]
  teachers: {
    id: string
    name: string | null
    email: string | null
    role: string | null
    auto_publish: boolean | null
    subjects: string | null
    live: number
    live_video: number
    review: number
    review_video: number
    draft: number
    rejected: number
    made: number
    submitted: number
    approved: number
    turned_down: number
    edits: number
    linked_copies: number
    links_made: number
    review_hours: number | null
    waiting_since: string | null
    waiting_hours: number | null
    first_at: string | null
    last_active: string | null
    uploads: number
    uploads_unfinished: number
    upload_mb: number
    claims: number
    plays: number
    watchers: number
  }[]
  subjects: {
    id: string
    name: string
    questions: number
    with_any: number
    with_written: number
    with_video: number
    in_review: number
    drafts: number
    live_by_teachers: number
  }[]
  queue: {
    id: string
    question_id: string
    question: string | null
    video: boolean
    kind: string
    submitted_at: string | null
    created_at: string
    note: string | null
    author: string | null
    author_id: string | null
    waiting_hours: number
  }[]
  ages: { day: number; three: number; week: number; older: number }
  reviewers: { name: string | null; actor_id: string | null; approved: number; rejected: number; last_at: string }[]
  uploads: {
    created_at: string
    updated_at: string
    title: string | null
    status: string
    error: string | null
    youtube_video_id: string | null
    privacy: string | null
    mb: number
    teacher: string | null
    teacher_id: string
    question: string | null
  }[]
  upload_status: Record<string, number>
  watched: { solution_id: string; question: string | null; teacher: string | null; plays: number; students: number; last_at: string }[]
  reading: { day: string; read: number; readers: number; video_plays: number; watchers: number }[]
  youtube: { channel: string | null; connected_at: string | null; last_ok_at: string | null; last_error: string | null } | null
  feed: {
    at: string
    action: Action
    video: boolean
    kind: string
    note: string | null
    rebuilt: boolean
    solution_id: string
    question_id: string | null
    question: string | null
    author: string | null
    author_id: string | null
    actor: string | null
  }[]
}

const RANGES: { key: string; label: string; days: number | null }[] = [
  { key: '1', label: 'Today', days: 1 },
  { key: '7', label: '7 days', days: 7 },
  { key: '30', label: '30 days', days: 30 },
  { key: 'all', label: 'All time', days: null },
]

const ACTIONS: { key: Action; label: string }[] = [
  { key: 'created', label: 'Made' },
  { key: 'edited', label: 'Edited' },
  { key: 'submitted', label: 'Submitted for review' },
  { key: 'approved', label: 'Approved (live)' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'unpublished', label: 'Unpublished' },
  { key: 'withdrawn', label: 'Back to draft' },
  { key: 'deleted', label: 'Deleted' },
  { key: 'linked', label: 'Copied by linking' },
  { key: 'unlinked', label: 'Copy taken off by unlinking' },
]
const ACTION_LABEL = new Map(ACTIONS.map((action) => [action.key, action.label]))
const ACTION_TONE: Record<Action, string> = {
  created: 'text-ink',
  edited: 'text-ink-muted',
  submitted: 'text-marked',
  withdrawn: 'text-ink-muted',
  approved: 'text-correct',
  rejected: 'text-incorrect',
  unpublished: 'text-incorrect',
  deleted: 'text-incorrect',
  linked: 'text-accent',
  unlinked: 'text-ink-muted',
}

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
    : ''

const day = (date: string) =>
  new Date(`${date}T00:00:00+05:30`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' })

/** Hours as "40 min", "5.5 h" or "3 d 4 h". */
function hours(value: number | null): string {
  if (value === null || value === undefined) return ''
  if (value < 1) return `${Math.round(value * 60)} min`
  if (value < 48) return `${Number(value.toFixed(1))} h`
  return `${Math.floor(value / 24)} d ${Math.round(value % 24)} h`
}

const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '')
const num = (value: number | null | undefined) => (value ?? 0).toLocaleString('en-IN')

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
const SMALL_TABLE = 'w-full text-left text-xs'
const HEAD = 'bg-surface-2 text-ink-muted'
const CELL = 'px-3 py-2 align-top'
const NUM = `${CELL} font-mono tabular-nums`
const H3 = 'mb-2 text-[0.8125rem] font-medium text-ink'
const BOX = 'mb-6 overflow-x-auto rounded-[3px] border border-rule'

function Head({ cells }: { cells: string[] }) {
  return (
    <thead className={HEAD}>
      <tr>
        {cells.map((head, at) => (
          <th key={`${head}-${at}`} className={`${CELL} font-medium`}>
            {head}
          </th>
        ))}
      </tr>
    </thead>
  )
}

function Tile({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return (
    <div className="rounded-[3px] border border-rule px-3 py-2">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="font-mono text-ink tabular-nums">{value}</p>
      {detail ? <p className="text-[0.6875rem] text-ink-faint">{detail}</p> : null}
    </div>
  )
}

function Kind({ video }: { video: boolean }) {
  return <span className={video ? 'text-accent' : 'text-ink-muted'}>{video ? 'Video' : 'Written'}</span>
}

/**
 * Everything about explanations, for watching the work (supabase/migrations/0071_solution_history.sql): where every one
 * stands, the review queue and how long it has waited, what each teacher made, submitted and had approved or turned
 * down, day by day, each subject's coverage, the reviewers, the video uploads, what students watch and read, and every
 * change as it happened. Admins only: it names people.
 */
export default async function ExplanationStatsPage({ searchParams }: { searchParams: SearchParams }) {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') redirect('/admin')
  const { teacher: rawTeacher, range: rawRange } = await searchParams
  const teacher = rawTeacher && /^[0-9a-f-]{36}$/i.test(rawTeacher) ? rawTeacher : null
  const range = RANGES.find((entry) => entry.key === rawRange) ?? RANGES[1]

  const { data, error } = await createAdminClient().rpc('solution_report', { p_since: since(range.days), p_author: teacher })
  if (error) console.error(`admin explanation stats: ${error.message}`)
  const report = data as Report | null

  const here = (next: { teacher?: string | null; range?: string }) => {
    const params = new URLSearchParams()
    const who = next.teacher === undefined ? teacher : next.teacher
    if (who) params.set('teacher', who)
    params.set('range', next.range ?? range.key)
    return `${ROUTES.adminSolutions}/stats?${params}`
  }
  const reviewHref = (authorId: string | null) =>
    authorId ? `${ROUTES.adminSolutions}?status=review&author=${authorId}` : `${ROUTES.adminSolutions}?status=review`

  if (!report) {
    return <p className="text-xs text-incorrect">The explanation report could not be read{error ? `: ${error.message}` : ''}.</p>
  }

  const now = report.now
  const person = teacher ? report.teachers.find((row) => row.id === teacher) : null
  const totalLive = now.live_written + now.live_video
  const totalReview = now.review_written + now.review_video
  const activity = (key: Action) => report.activity[key] ?? { written: 0, video: 0 }

  return (
    <div>
      <div className="mb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-medium text-ink">Explanation stats</h2>
          <Link href={reviewHref(teacher)} className="text-xs text-accent hover:underline">
            Open the review queue
          </Link>
        </div>
        <p className="text-xs text-ink-muted">
          Every explanation, written and video: where each stands, who made what and when, the review queue, coverage, uploads, and
          what students use. Times are India time. Changes are recorded one by one from 29 Oct 2026; before that the history is
          rebuilt from each explanation&apos;s latest dates (marked “rebuilt”), so a rejection followed by a resubmission before then
          shows only its latest round.
        </p>
        {teacher ? (
          <p className="mt-1 text-xs">
            Showing <span className="font-medium text-ink">{person?.name ?? person?.email ?? 'one teacher'}</span>
            {person?.email ? <span className="text-ink-faint"> ({person.email})</span> : null}.{' '}
            <Link href={here({ teacher: null })} className="text-accent hover:underline">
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

      <h3 className={H3}>Where everything stands now</h3>
      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="Live" value={num(totalLive)} detail={`${num(now.live_written)} written · ${num(now.live_video)} video`} />
        <Tile
          label="In review"
          value={num(totalReview)}
          detail={`${num(now.review_written)} written · ${num(now.review_video)} video`}
        />
        <Tile
          label="Oldest waiting"
          value={now.oldest_review_hours !== null ? hours(now.oldest_review_hours) : 'None'}
          detail={now.oldest_review ? `since ${when(now.oldest_review)}` : undefined}
        />
        <Tile
          label="Drafts (not submitted)"
          value={num(now.draft_written + now.draft_video)}
          detail={`${num(now.draft_written)} written · ${num(now.draft_video)} video`}
        />
        <Tile
          label="Rejected"
          value={num(now.rejected_written + now.rejected_video)}
          detail={`${num(now.rejected_written)} written · ${num(now.rejected_video)} video`}
        />
        <Tile label="Live by teachers" value={num(now.live_by_teachers)} detail={`${num(now.live_imported)} imported`} />
        {teacher ? null : (
          <>
            <Tile
              label="Questions with an explanation"
              value={pct(now.questions_with_any, now.questions_published)}
              detail={`${num(now.questions_with_any)} of ${num(now.questions_published)} published`}
            />
            <Tile
              label="With a written one"
              value={num(now.questions_with_written)}
              detail={pct(now.questions_with_written, now.questions_published)}
            />
            <Tile
              label="With a video"
              value={num(now.questions_with_video)}
              detail={pct(now.questions_with_video, now.questions_published)}
            />
            <Tile
              label="Linked copies (live)"
              value={num(now.live_linked_copies)}
              detail={`${num(now.questions_linked)} questions linked`}
            />
          </>
        )}
      </div>

      <h3 className={H3}>Review queue, oldest first</h3>
      <div className="mb-2 flex flex-wrap gap-2 text-xs">
        {[
          ['Under a day', report.ages.day],
          ['1–3 days', report.ages.three],
          ['3–7 days', report.ages.week],
          ['Over a week', report.ages.older],
        ].map(([label, count]) => (
          <span key={label} className="rounded-full border border-rule px-2.5 py-1 text-ink-muted">
            {label}: <span className="font-mono text-ink">{count}</span>
          </span>
        ))}
      </div>
      {report.queue.length === 0 ? (
        <p className="mb-6 text-xs text-ink-muted">Nothing is waiting for review.</p>
      ) : (
        <div className={BOX}>
          <table className={TABLE}>
            <Head cells={['Waiting', 'Teacher', 'Question', 'Type', 'Submitted', 'Note', '']} />
            <tbody>
              {report.queue.map((row) => (
                <tr key={row.id} className="border-t border-rule">
                  <td className={`${NUM} whitespace-nowrap ${row.waiting_hours >= 72 ? 'text-incorrect' : ''}`}>{hours(row.waiting_hours)}</td>
                  <td className={CELL}>
                    {row.author_id ? (
                      <Link href={here({ teacher: row.author_id })} className="text-ink hover:underline">
                        {row.author ?? 'Unnamed'}
                      </Link>
                    ) : (
                      <span className="text-ink-muted">{row.kind === 'official' ? 'Imported' : 'Unknown'}</span>
                    )}
                  </td>
                  <td className={CELL}>
                    <Link href={`/admin/questions/${row.question_id}`} className="text-accent hover:underline">
                      {row.question ?? 'A question'}
                    </Link>
                  </td>
                  <td className={CELL}><Kind video={row.video} /></td>
                  <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(row.submitted_at ?? row.created_at)}</td>
                  <td className={CELL}>{row.note ?? ''}</td>
                  <td className={CELL}>
                    <Link href={reviewHref(row.author_id)} className="whitespace-nowrap text-accent hover:underline">
                      Review
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid gap-x-4 lg:grid-cols-2">
        <div>
          <h3 className={H3}>What happened in this period</h3>
          <div className={BOX}>
            <table className={SMALL_TABLE}>
              <Head cells={['', 'Written', 'Video', 'Total']} />
              <tbody>
                {ACTIONS.map((action) => {
                  const counts = activity(action.key)
                  return (
                    <tr key={action.key} className="border-t border-rule">
                      <td className={`${CELL} ${ACTION_TONE[action.key]}`}>{action.label}</td>
                      <td className={NUM}>{num(counts.written)}</td>
                      <td className={NUM}>{num(counts.video)}</td>
                      <td className={NUM}>{num(counts.written + counts.video)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <h3 className={H3}>Reviewers in this period</h3>
          {report.reviewers.length === 0 ? (
            <p className="mb-6 text-xs text-ink-muted">No teacher’s explanation was reviewed in this period.</p>
          ) : (
            <div className={BOX}>
              <table className={SMALL_TABLE}>
                <Head cells={['Reviewer', 'Approved', 'Rejected or unpublished', 'Last review']} />
                <tbody>
                  {report.reviewers.map((row) => (
                    <tr key={row.actor_id ?? 'none'} className="border-t border-rule">
                      <td className={CELL}>{row.name ?? (row.actor_id ? 'Unnamed' : 'Published without review')}</td>
                      <td className={NUM}>{row.approved}</td>
                      <td className={NUM}>{row.rejected}</td>
                      <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(row.last_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <h3 className={H3}>Day by day</h3>
      {report.days.length === 0 ? (
        <p className="mb-6 text-xs text-ink-muted">Nothing happened in this period.</p>
      ) : (
        <div className={BOX}>
          <table className={TABLE}>
            <Head
              cells={[
                'Day',
                'Made (written)',
                'Made (video)',
                'Submitted (written)',
                'Submitted (video)',
                'Approved (written)',
                'Approved (video)',
                'Rejected',
                'Edited',
                'Deleted',
                'Linked',
                'Teachers at work',
              ]}
            />
            <tbody>
              {report.days.map((row) => (
                <tr key={row.day} className="border-t border-rule">
                  <td className={`${CELL} whitespace-nowrap`}>{day(row.day)}</td>
                  <td className={NUM}>{num(row.created_w)}</td>
                  <td className={NUM}>{num(row.created_v)}</td>
                  <td className={NUM}>{num(row.submitted_w)}</td>
                  <td className={NUM}>{num(row.submitted_v)}</td>
                  <td className={NUM}>{num(row.approved_w)}</td>
                  <td className={NUM}>{num(row.approved_v)}</td>
                  <td className={NUM}>{num(row.rejected)}</td>
                  <td className={NUM}>{num(row.edited)}</td>
                  <td className={NUM}>{num(row.deleted)}</td>
                  <td className={NUM}>{num(row.linked)}</td>
                  <td className={NUM}>{num(row.teachers)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className={H3}>Teachers</h3>
      <p className="mb-2 text-xs text-ink-muted">
        Live, in review, drafts and rejected are as of now; made, submitted, approved, turned down and edits are in this period.
        Review wait is the middle time from submitting to being reviewed. Copies on linked questions are not counted as a
        teacher’s own work: Linked copies is how many live copies of their explanations show on linked questions now, and
        Links made is how many copies they made by linking questions in this period.
      </p>
      <div className={BOX}>
        <table className={TABLE}>
          <Head
            cells={[
              'Teacher',
              'Live',
              'In review',
              'Drafts',
              'Rejected',
              'Made',
              'Submitted',
              'Approved',
              'Turned down',
              'Edits',
              'Linked copies',
              'Links made',
              'Review wait',
              'Oldest waiting',
              'Uploads',
              'Video plays',
              'Working on',
              'First',
              'Last active',
            ]}
          />
          <tbody>
            {report.teachers.map((row) => (
              <tr key={row.id} className="border-t border-rule">
                <td className={CELL}>
                  <Link href={here({ teacher: row.id })} className="text-ink hover:underline">
                    {row.name ?? row.email ?? 'Unnamed'}
                  </Link>
                  {row.email ? <span className="block text-ink-faint">{row.email}</span> : null}
                  <span className="block text-ink-faint">
                    {row.role ?? ''}
                    {row.auto_publish ? ' · publishes without review' : ''}
                  </span>
                  {row.subjects ? <span className="block max-w-56 text-ink-faint">{row.subjects}</span> : null}
                </td>
                <td className={NUM}>
                  {row.live}
                  {row.live_video ? <span className="block text-ink-faint">{row.live_video} video</span> : null}
                </td>
                <td className={NUM}>
                  {row.review ? (
                    <Link href={reviewHref(row.id)} className="text-accent hover:underline">
                      {row.review}
                    </Link>
                  ) : (
                    0
                  )}
                  {row.review_video ? <span className="block text-ink-faint">{row.review_video} video</span> : null}
                </td>
                <td className={NUM}>{row.draft}</td>
                <td className={NUM}>{row.rejected}</td>
                <td className={NUM}>{row.made}</td>
                <td className={NUM}>{row.submitted}</td>
                <td className={NUM}>{row.approved}</td>
                <td className={NUM}>{row.turned_down}</td>
                <td className={NUM}>{row.edits}</td>
                <td className={NUM}>{row.linked_copies}</td>
                <td className={NUM}>{row.links_made}</td>
                <td className={`${NUM} whitespace-nowrap`}>{hours(row.review_hours)}</td>
                <td className={`${NUM} whitespace-nowrap ${(row.waiting_hours ?? 0) >= 72 ? 'text-incorrect' : ''}`}>
                  {hours(row.waiting_hours)}
                </td>
                <td className={NUM}>
                  {row.uploads}
                  {row.uploads ? <span className="block text-ink-faint">{num(row.upload_mb)} MB</span> : null}
                  {row.uploads_unfinished ? <span className="block text-incorrect">{row.uploads_unfinished} unfinished</span> : null}
                </td>
                <td className={NUM}>
                  {row.plays}
                  {row.watchers ? <span className="block text-ink-faint">{row.watchers} students</span> : null}
                </td>
                <td className={NUM}>{row.claims ? `${row.claims} claimed` : ''}</td>
                <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(row.first_at)}</td>
                <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(row.last_active)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {teacher ? null : (
        <>
          <h3 className={H3}>Subjects: how many published questions have an explanation</h3>
          <div className={BOX}>
            <table className={TABLE}>
              <Head cells={['Subject', 'Published questions', 'With an explanation', '', 'Written', 'Video', 'In review', 'Drafts', 'Live by teachers']} />
              <tbody>
                {report.subjects.map((row) => {
                  const share = row.questions > 0 ? row.with_any / row.questions : 0
                  return (
                    <tr key={row.id} className="border-t border-rule">
                      <td className={CELL}>{row.name}</td>
                      <td className={NUM}>{num(row.questions)}</td>
                      <td className={`${NUM} whitespace-nowrap`}>
                        {num(row.with_any)} <span className="text-ink-faint">({pct(row.with_any, row.questions)})</span>
                      </td>
                      <td className={`${CELL} w-32`}>
                        <div className="h-2 rounded-full bg-surface-2">
                          <div className="h-2 rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
                        </div>
                      </td>
                      <td className={NUM}>{num(row.with_written)}</td>
                      <td className={NUM}>{num(row.with_video)}</td>
                      <td className={NUM}>{num(row.in_review)}</td>
                      <td className={NUM}>{num(row.drafts)}</td>
                      <td className={NUM}>{num(row.live_by_teachers)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3 className={H3}>Video uploads in this period</h3>
      <div className="mb-2 flex flex-wrap gap-2 text-xs">
        {Object.entries(report.upload_status).map(([status, count]) => (
          <span key={status} className="rounded-full border border-rule px-2.5 py-1 text-ink-muted">
            {status}: <span className="font-mono text-ink">{count}</span>
          </span>
        ))}
        {report.youtube ? (
          <span className="rounded-full border border-rule px-2.5 py-1 text-ink-muted">
            YouTube channel{report.youtube.channel ? ` ${report.youtube.channel}` : ''}: last worked {when(report.youtube.last_ok_at)}
            {report.youtube.last_error ? <span className="text-incorrect"> · last error: {report.youtube.last_error}</span> : null}
          </span>
        ) : (
          <span className="rounded-full border border-rule px-2.5 py-1 text-incorrect">YouTube is not connected</span>
        )}
      </div>
      {report.uploads.length === 0 ? (
        <p className="mb-6 text-xs text-ink-muted">No videos were uploaded in this period.</p>
      ) : (
        <div className={BOX}>
          <table className={TABLE}>
            <Head cells={['When', 'Teacher', 'Title', 'Question', 'Size', 'Status', 'Video']} />
            <tbody>
              {report.uploads.map((row, at) => (
                <tr key={`${row.created_at}-${at}`} className="border-t border-rule">
                  <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(row.created_at)}</td>
                  <td className={CELL}>
                    <Link href={here({ teacher: row.teacher_id })} className="text-ink hover:underline">
                      {row.teacher ?? 'Unnamed'}
                    </Link>
                  </td>
                  <td className={CELL}>{row.title ?? ''}</td>
                  <td className={CELL}>{row.question ?? ''}</td>
                  <td className={`${NUM} whitespace-nowrap`}>{num(row.mb)} MB</td>
                  <td className={CELL}>
                    <span className={row.status === 'done' ? 'text-correct' : 'text-incorrect'}>{row.status}</span>
                    {row.error ? <span className="block text-incorrect">{row.error}</span> : null}
                  </td>
                  <td className={CELL}>
                    {row.youtube_video_id ? (
                      <a
                        href={`https://www.youtube.com/watch?v=${row.youtube_video_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-accent hover:underline"
                      >
                        Watch
                      </a>
                    ) : (
                      ''
                    )}
                    {row.privacy ? <span className="block text-ink-faint">{row.privacy}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid gap-x-4 lg:grid-cols-2">
        {teacher ? null : (
          <div>
            <h3 className={H3}>What students use, day by day</h3>
            {report.reading.length === 0 ? (
              <p className="mb-6 text-xs text-ink-muted">Nothing in this period.</p>
            ) : (
              <div className={BOX}>
                <table className={SMALL_TABLE}>
                  <Head cells={['Day', 'Written ones opened', 'Students reading', 'Video plays', 'Students watching']} />
                  <tbody>
                    {report.reading.map((row) => (
                      <tr key={row.day} className="border-t border-rule">
                        <td className={`${CELL} whitespace-nowrap`}>{day(row.day)}</td>
                        <td className={NUM}>{num(row.read)}</td>
                        <td className={NUM}>{num(row.readers)}</td>
                        <td className={NUM}>{num(row.video_plays)}</td>
                        <td className={NUM}>{num(row.watchers)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
        <div>
          <h3 className={H3}>Most watched videos in this period</h3>
          {report.watched.length === 0 ? (
            <p className="mb-6 text-xs text-ink-muted">No video explanation was played in this period.</p>
          ) : (
            <div className={BOX}>
              <table className={SMALL_TABLE}>
                <Head cells={['Question', 'Teacher', 'Plays', 'Students', 'Last played']} />
                <tbody>
                  {report.watched.map((row) => (
                    <tr key={row.solution_id} className="border-t border-rule">
                      <td className={CELL}>{row.question ?? ''}</td>
                      <td className={CELL}>{row.teacher ?? ''}</td>
                      <td className={NUM}>{row.plays}</td>
                      <td className={NUM}>{row.students}</td>
                      <td className={`${CELL} whitespace-nowrap text-ink-muted`}>{when(row.last_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <h3 className={H3}>Everything that happened, newest first</h3>
      <p className="mb-2 text-xs text-ink-muted">
        Imported explanations’ rebuilt “made” and “approved” are left out here (they are in the counts above).
      </p>
      {report.feed.length === 0 ? (
        <p className="text-xs text-ink-muted">Nothing happened in this period.</p>
      ) : (
        <div className={BOX}>
          <table className={TABLE}>
            <Head cells={['When', 'What', 'Type', 'Teacher', 'By', 'Question', 'Note']} />
            <tbody>
              {report.feed.map((row, at) => (
                <tr key={`${row.solution_id}-${row.at}-${row.action}-${at}`} className="border-t border-rule">
                  <td className={`${CELL} whitespace-nowrap text-ink-muted`}>
                    {when(row.at)}
                    {row.rebuilt ? <span className="block text-ink-faint">rebuilt</span> : null}
                  </td>
                  <td className={`${CELL} ${ACTION_TONE[row.action]}`}>{ACTION_LABEL.get(row.action) ?? row.action}</td>
                  <td className={CELL}><Kind video={row.video} /></td>
                  <td className={CELL}>
                    {row.author_id ? (
                      <Link href={here({ teacher: row.author_id })} className="text-ink hover:underline">
                        {row.author ?? 'Unnamed'}
                      </Link>
                    ) : (
                      <span className="text-ink-muted">Imported</span>
                    )}
                  </td>
                  <td className={CELL}>{row.actor ?? (row.rebuilt ? '' : 'The server')}</td>
                  <td className={CELL}>
                    {row.question_id && row.action !== 'deleted' ? (
                      <Link href={`/admin/questions/${row.question_id}`} className="text-accent hover:underline">
                        {row.question ?? 'A question'}
                      </Link>
                    ) : (
                      (row.question ?? '')
                    )}
                  </td>
                  <td className={CELL}>{row.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
