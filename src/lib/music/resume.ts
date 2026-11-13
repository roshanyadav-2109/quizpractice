/**
 * A song playing when the page is reloaded or left by a full page load: where it was, so the next page picks it up again
 * (src/components/music/FocusMusic.tsx). Kept for this tab only, and only for a few minutes.
 */
export const RESUME_KEY = 'qs-music-resume'
export const RESUME_FOR_MS = 10 * 60_000

export interface Resume {
  id: string
  title: string
  author: string
  at: number
  queue: string[]
  order: string[]
  songs: { id: string; title: string; author: string; seconds?: number }[]
  saved: number
}
