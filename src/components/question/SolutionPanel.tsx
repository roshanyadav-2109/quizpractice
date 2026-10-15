import { BlockRenderer } from '@/components/blocks/BlockRenderer'
import type { SolutionRow } from '@/types/db'
import { EmptyState } from '@/components/ui/EmptyState'
import { parseYouTubeUrl } from '@/lib/youtube/url'
import { CleanPlayer } from '@/components/video/CleanPlayer'
import { SketchQuestionProvider } from '@/components/blocks/SketchQuestionCard'
import type { QuestionWithAnswerData } from './QuestionWithAnswer'

/** What the panel needs of an explanation: the student API's rows, or a full row in the admin review. */
export type SolutionView = Pick<SolutionRow, 'id' | 'kind' | 'body' | 'video_url'> & {
  author_name?: string | null
  shared?: boolean
}

/**
 * The worked solution for one question, as the Solution sheet in the exam
 * runner shows it.
 *
 * Text first, then the video in its own card — and the card only exists when
 * there is a video. An empty "video coming soon" box would be a placeholder.
 *
 * One explanation serves every copy of a question across papers and years,
 * so an explanation written on another copy says so, quietly: a teacher who
 * mentions "this paper" was talking about that one.
 */
export function SolutionPanel({
  solutions,
  showAuthor = true,
  videoInline = true,
  showKind = true,
  question = null,
}: {
  solutions: SolutionView[]
  /** Who wrote it: for staff reviewing; students are not shown it. */
  showAuthor?: boolean
  /** False where a YouTube video plays from the docked frame instead (the exam runner). */
  videoInline?: boolean
  /** False where the tab already says what this is (a coding question's Solution tab). */
  showKind?: boolean
  /** The question these explain: a board drawing that had the question card behind its ink draws the question there. */
  question?: QuestionWithAnswerData | null
}) {
  if (!solutions.length) {
    return (
      <EmptyState framed={false} size="sm" art="no-solution" title="No explanation yet">
        No worked solution has been written for this question yet.
      </EmptyState>
    )
  }

  return (
    <SketchQuestionProvider question={question}>
    <div className="flex flex-col gap-4">
      {solutions.map((solution) => (
        <section key={solution.id} aria-label={kindLabel(solution.kind)}>
          <div className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 ${showKind || (showAuthor && solution.author_name) ? 'mb-2' : ''}`}>
            {showKind ? <p className="label">{kindLabel(solution.kind)}</p> : null}
            {showAuthor && solution.author_name ? (
              <p className="text-meta text-ink-muted">Explained by {solution.author_name}</p>
            ) : null}
          </div>
          {solution.shared ? (
            <p className="mb-2 text-meta text-ink-faint">Recorded for the same question in another paper.</p>
          ) : null}

          {solution.body?.length ? (
            <div className="paper text-ink">
              <BlockRenderer blocks={solution.body} context="solution" />
            </div>
          ) : null}

          {solution.video_url && !videoInline && parseYouTubeUrl(solution.video_url) && !solution.body?.length ? (
            <p className="text-ui text-ink-muted max-md:hidden">This one is explained on video: watch it from the frame at the bottom left.</p>
          ) : null}

          {/* Where the docked frame plays it (a tablet up), the video is left out here; a phone plays it here. */}
          {solution.video_url ? (
            <div
              className={`mt-4 overflow-hidden rounded-card border border-rule bg-surface ${
                !videoInline && parseYouTubeUrl(solution.video_url) ? 'md:hidden' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <p className="text-ui text-ink">Video solution</p>
              </div>
              <VideoEmbed url={solution.video_url} />
            </div>
          ) : null}
        </section>
      ))}
    </div>
    </SketchQuestionProvider>
  )
}

function kindLabel(kind: SolutionView['kind']): string {
  switch (kind) {
    case 'official':
      return 'Explanation'
    case 'community':
      return 'Explanation from a student'
    case 'ai':
      return 'AI-generated — verify before relying on it'
    default:
      return 'Explanation'
  }
}

function VideoEmbed({ url }: { url: string }) {
  // A YouTube video plays in the site's own player, with nothing of YouTube's shown (components/video/CleanPlayer).
  const youtube = parseYouTubeUrl(url)
  if (youtube) return <CleanPlayer video={youtube} title="Video solution" />

  const embed = toEmbedUrl(url)

  if (!embed) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="block px-4 pb-4 text-ui text-accent hover:underline"
      >
        Watch the video solution
      </a>
    )
  }

  // On a narrow phone the frame keeps its height rather than its ratio.
  return (
    <div className="bg-black">
      <iframe
        src={embed}
        title="Video solution"
        loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video min-h-[200px] w-full min-w-[200px]"
      />
    </div>
  )
}

/** Recognises the other hosts we support (YouTube has its own player above); anything else falls back to a plain link. */
function toEmbedUrl(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }

  const host = url.hostname.replace(/^www\./, '')

  if (host === 'vimeo.com') {
    const id = url.pathname.split('/').filter(Boolean)[0]
    return id && /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}` : null
  }

  // Cloudflare Stream and Bunny already hand out embeddable iframe URLs.
  if (host.endsWith('videodelivery.net') || host.endsWith('cloudflarestream.com')) {
    return raw
  }
  if (host.endsWith('mediadelivery.net') || host.endsWith('b-cdn.net')) {
    return raw
  }

  return null
}
