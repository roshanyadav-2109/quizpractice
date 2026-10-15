import type { YouTubeRef } from '@/lib/youtube/url'

/**
 * An explanation's video, asked for when the student presses Play (/api/video): a YouTube video to play in the site's
 * player, or another site's link. Browser only. Throws with a sentence for the student when it cannot be had.
 */
export async function fetchVideo(questionId: string, solutionId: string): Promise<{ kind: 'youtube'; video: YouTubeRef } | { kind: 'link'; url: string }> {
  let response: Response
  try {
    response = await fetch('/api/video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId, solutionId }),
      cache: 'no-store',
    })
  } catch {
    throw new Error('The video could not be reached. Check your connection and try again.')
  }
  const body = (await response.json().catch(() => null)) as
    | { kind: 'youtube'; id: string; start: number | null }
    | { kind: 'link'; url: string }
    | { error?: string }
    | null
  if (!response.ok || !body || !('kind' in body)) {
    throw new Error((body && 'error' in body && body.error) || 'The video could not be loaded. Try again.')
  }
  return body.kind === 'youtube' ? { kind: 'youtube', video: { id: body.id, start: body.start } } : { kind: 'link', url: body.url }
}

/** For the player: the YouTube video, or a sentence when the explanation's video is not on YouTube. */
export async function fetchYouTube(questionId: string, solutionId: string): Promise<YouTubeRef> {
  const result = await fetchVideo(questionId, solutionId)
  if (result.kind !== 'youtube') throw new Error('This video plays on another site.')
  return result.video
}
