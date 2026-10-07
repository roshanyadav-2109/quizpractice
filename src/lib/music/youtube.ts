/**
 * Turning a YouTube address a student pastes into something the focus-music player may embed.
 *
 * Only YouTube's own addresses are accepted (youtube.com, music.youtube.com, youtu.be), and only the two id shapes
 * YouTube uses, so nothing a student pastes ever becomes part of a page address except a validated id.
 * The player is YouTube's embed on the privacy-enhanced domain; the songs, their licences and any ads are YouTube's.
 */

export type MusicSource =
  /** One video or live stream. */
  | { kind: 'video'; id: string }
  /** A playlist: it plays on through its videos. */
  | { kind: 'playlist'; id: string }

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const PLAYLIST_ID = /^[A-Za-z0-9_-]{10,64}$/
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'])

/** The video or playlist behind a pasted YouTube address, or null when it is not one. */
export function parseMusicLink(input: string): MusicSource | null {
  const text = input.trim()
  if (!text || text.length > 300) return null
  let url: URL
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (!HOSTS.has(url.hostname.toLowerCase())) return null

  const list = url.searchParams.get('list')
  // A playlist wins over a single video: "watch?v=…&list=…" means "this playlist, from here".
  if (list && PLAYLIST_ID.test(list)) return { kind: 'playlist', id: list }

  if (url.hostname.toLowerCase() === 'youtu.be') {
    const id = url.pathname.split('/')[1] ?? ''
    return VIDEO_ID.test(id) ? { kind: 'video', id } : null
  }
  const watched = url.searchParams.get('v')
  if (watched && VIDEO_ID.test(watched)) return { kind: 'video', id: watched }
  const [, first, second] = url.pathname.split('/')
  if ((first === 'embed' || first === 'live' || first === 'shorts') && second && VIDEO_ID.test(second)) return { kind: 'video', id: second }
  return null
}

/** The address of the embedded player. It starts playing as soon as it loads, which only happens after a press. */
export function embedUrl(source: MusicSource): string {
  const common = 'autoplay=1&rel=0&playsinline=1&modestbranding=1'
  return source.kind === 'playlist'
    ? `https://www.youtube-nocookie.com/embed/videoseries?list=${source.id}&${common}`
    : `https://www.youtube-nocookie.com/embed/${source.id}?${common}`
}
