import type { PageComment } from '@/lib/seo/discussion'
import { formatShortDate } from '@/lib/format'

/**
 * What students wrote under a paper's open questions, in the page itself: each comment as the discussion panel draws
 * one (name, text, date), replies indented under the comment they answer. Nothing at all when no one has written yet.
 */
export function OpenDiscussion({ questions }: { questions: { number: number; comments: PageComment[] }[] }) {
  const withComments = questions.filter((question) => question.comments.length > 0)
  if (withComments.length === 0) return null
  return (
    <section aria-labelledby="open-discussion" className="rounded-card border border-rule bg-surface p-5">
      <h2 id="open-discussion" className="text-card font-medium text-ink">
        Discussion on these questions
      </h2>
      <div className="mt-4 flex flex-col gap-6">
        {withComments.map((question) => {
          const top = question.comments.filter((comment) => !comment.parentId)
          const repliesTo = (id: string) => question.comments.filter((comment) => comment.parentId === id)
          return (
            <div key={question.number}>
              <h3 className="text-meta font-medium text-ink-muted">
                <a href={`#q${question.number}`} className="hover:text-ink">
                  Question {question.number}
                </a>
              </h3>
              <ul className="mt-3 flex flex-col gap-4">
                {top.map((comment) => (
                  <li key={comment.id}>
                    <Comment comment={comment} />
                    {repliesTo(comment.id).length > 0 ? (
                      <ul className="mt-3 ml-6 flex flex-col gap-4">
                        {repliesTo(comment.id).map((reply) => (
                          <li key={reply.id}>
                            <Comment comment={reply} />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function Comment({ comment }: { comment: PageComment }) {
  return (
    <div>
      <div className="rounded-card bg-surface-2 px-4 py-2.5">
        <p className="text-meta font-medium text-ink">{comment.name}</p>
        <p className="mt-0.5 text-ui leading-relaxed whitespace-pre-wrap text-ink">{comment.body}</p>
      </div>
      <p className="mt-1 px-2 text-meta text-ink-faint">
        <time dateTime={comment.createdAt} className="tabular-nums">
          {formatShortDate(comment.createdAt)}
        </time>
      </p>
    </div>
  )
}
