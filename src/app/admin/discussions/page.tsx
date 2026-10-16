import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { ActionButton } from '@/components/admin/ActionButton'
import { EmptyState } from '@/components/ui/EmptyState'
import { blocksToText, parseBlocks } from '@/lib/blocks/schema'
import { formatSession } from '@/lib/format'
import { setDiscussionRemoved } from './actions'

export const dynamic = 'force-dynamic'

type SearchParams = Promise<{ show?: string }>

interface DiscussionRecord {
  id: string
  body: string
  is_deleted: boolean
  parent_id: string | null
  created_at: string
  author: { display_name: string | null } | null
  questions: {
    id: string
    number: number
    body: unknown
    set_id: string
    question_sets: {
      set_code: string
      question_papers: {
        session_date: string | null
        subjects: { name: string } | null
        exam_types: { name: string } | null
      } | null
    } | null
  } | null
}

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'live', label: 'Visible' },
  { value: 'removed', label: 'Removed' },
]

const WHEN = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })

/**
 * Every comment in every question's discussion, newest first, removed ones
 * included (staff can read them). Each shows who wrote it, when, the question
 * it is under, and a button to remove it from the discussion or bring it back.
 * Comments with links never get here: the database refuses them (0060).
 */
export default async function AdminDiscussionsPage({ searchParams }: { searchParams: SearchParams }) {
  const { show = 'all' } = await searchParams
  const supabase = await createClient()

  let query = supabase
    .from('discussions')
    .select(
      `id, body, is_deleted, parent_id, created_at,
       author:profiles(display_name),
       questions(id, number, body, set_id, question_sets(set_code, question_papers(session_date, subjects(name), exam_types(name))))`,
    )
    .order('created_at', { ascending: false })
    .limit(300)
  if (show === 'live') query = query.eq('is_deleted', false)
  if (show === 'removed') query = query.eq('is_deleted', true)

  const { data, error } = await query
  if (error) console.error(`admin discussions: ${error.message}`)
  const comments = (data ?? []) as unknown as DiscussionRecord[]

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-medium text-ink">Discussions</h2>
        <div className="flex gap-1.5">
          {FILTERS.map((filter) => (
            <Link
              key={filter.value}
              href={`/admin/discussions?show=${filter.value}`}
              className={`rounded-full px-3 py-1 text-xs transition-colors ${
                show === filter.value
                  ? 'bg-accent text-accent-ink'
                  : 'border border-rule text-ink-muted hover:border-rule-strong hover:text-ink'
              }`}
            >
              {filter.label}
            </Link>
          ))}
        </div>
      </div>

      {error ? (
        <p className="rounded-md bg-incorrect-soft px-3 py-2 text-xs text-incorrect">
          The discussions could not be loaded: {error.message}
        </p>
      ) : comments.length === 0 ? (
        <EmptyState size="sm" art="no-discussion" title="No comments here">
          Nothing has been posted yet.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {comments.map((comment) => {
            const question = comment.questions
            const paper = question?.question_sets?.question_papers
            const where = paper
              ? `${paper.subjects?.name ?? 'Unknown subject'} ${paper.exam_types?.name ?? ''}${paper.session_date ? ` of ${formatSession(paper.session_date)}` : ''}`
              : null
            return (
              <li
                key={comment.id}
                className={`rounded-lg border border-rule bg-surface p-4 ${comment.is_deleted ? 'opacity-70' : ''}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-ink-faint">
                      <span className="text-ink">{comment.author?.display_name ?? 'Deleted account'}</span>
                      {comment.parent_id ? ', replying in a thread' : ''}, {WHEN.format(new Date(comment.created_at))}
                    </p>
                    <p className="mt-1.5 text-sm whitespace-pre-wrap text-ink">{comment.body}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {comment.is_deleted ? (
                      <>
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[0.6875rem] text-ink-muted">Removed</span>
                        <ActionButton
                          label="Restore"
                          action={async () => {
                            'use server'
                            return setDiscussionRemoved(comment.id, false)
                          }}
                        />
                      </>
                    ) : (
                      <ActionButton
                        label="Remove"
                        tone="danger"
                        action={async () => {
                          'use server'
                          return setDiscussionRemoved(comment.id, true)
                        }}
                      />
                    )}
                  </div>
                </div>

                {question ? (
                  <div className="mt-3 border-t border-rule pt-3">
                    <p className="truncate text-xs text-ink-muted">
                      {where ? `${where}, ` : ''}Q{question.number}: {blocksToText(parseBlocks(question.body)).slice(0, 120)}
                    </p>
                    <div className="mt-1.5 flex gap-3 text-xs">
                      <Link
                        href={`/practice/${question.set_id}?mode=learning#question-${question.id}`}
                        className="text-accent hover:underline"
                      >
                        See it in the paper
                      </Link>
                      <Link href={`/admin/questions/${question.id}`} className="text-accent hover:underline">
                        Edit the question
                      </Link>
                    </div>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
