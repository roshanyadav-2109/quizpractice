/**
 * What a student listens to in the study-music player (components/music/FocusMusic.tsx), counted in their browser and
 * reported to /api/music/played, which keeps it (music_plays and music_searches, migration 0070) for /admin/music.
 *
 *  - Each song that plays is one play, named by a random key: the seconds it actually played (paused, buffering and
 *    waiting for a tap do not count), how it was chosen, and how it ended.
 *  - Reports are small and few: every 5 minutes while there is something new, when the screen is hidden (at most once a
 *    minute), and when it is left. A play reported again only grows, so a lost report costs nothing but its news.
 *  - Plays shorter than 10 seconds are left out: a tap past a song is not a listen.
 *  - The screen a report names is the one the latest song began on (or search was typed on), noted at that moment: on
 *    leaving through a link the address is already the next page's when the last report goes.
 */

export const PLAY_SOURCES = ['station', 'search', 'popular', 'up-next', 'link'] as const
export type PlaySource = (typeof PLAY_SOURCES)[number]
export const PLAY_ENDINGS = ['finished', 'skipped', 'stopped', 'left'] as const
export type PlayEnding = (typeof PLAY_ENDINGS)[number]

export const MUSIC_ENDPOINT = '/api/music/played'
export const REPORT_EVERY_MS = 5 * 60_000
/** A hidden screen reports at most this often: flicking between apps must not send a report each time. */
export const HIDDEN_GAP_MS = 60_000
export const MIN_SECONDS = 10
export const MAX_PLAYS = 50
export const MAX_SEARCHES = 50

export interface Song {
  video: string
  title: string
  channel: string
  source: PlaySource
  station: string | null
  query: string | null
}

export interface PlayReport extends Song {
  key: string
  /** Seconds since it began. */
  ago: number
  /** Seconds it actually played. */
  seconds: number
  ended: PlayEnding | null
}

export interface MusicReport {
  page: string
  plays: PlayReport[]
  searches: { q: string; ago: number }[]
}

interface Play extends Song {
  key: string
  began: number
  /** Milliseconds played before the current stretch. */
  played: number
  /** When the current stretch of sound began, or null while it is silent. */
  since: number | null
  ended: PlayEnding | null
  changed: boolean
}

function randomKey(): string {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function sendReport(report: MusicReport, leaving: boolean) {
  const body = JSON.stringify(report)
  // A screen being left may be gone before a request finishes: the browser's beacon outlives it.
  try {
    if (leaving && navigator.sendBeacon?.(MUSIC_ENDPOINT, new Blob([body], { type: 'application/json' }))) return
  } catch {
    // No beacon here: the request below, kept alive.
  }
  void fetch(MUSIC_ENDPOINT, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    keepalive: true,
  }).catch(() => {
    // Offline or refused: the next report carries the plays again (a play's seconds only grow).
  })
}

export class Listening {
  private plays: Play[] = []
  private searches: { q: string; at: number }[] = []
  private sentAt = -Infinity
  /** The screen the latest song began on, or the latest search was typed on. */
  private where: string | null = null
  private readonly now: () => number
  private readonly send: (report: MusicReport, leaving: boolean) => void
  private readonly page: () => string

  constructor(options: { now?: () => number; send?: (report: MusicReport, leaving: boolean) => void; page?: () => string } = {}) {
    this.now = options.now ?? (() => performance.now())
    this.send = options.send ?? sendReport
    this.page = options.page ?? (() => `${window.location.pathname}${window.location.search}`.slice(0, 300))
  }

  private open(): Play | null {
    const last = this.plays[this.plays.length - 1]
    return last && last.ended === null ? last : null
  }

  /** The song playing now, if one is. */
  get current(): string | null {
    return this.open()?.video ?? null
  }

  /** A new song has begun to sound. The one before it, if still open, moved on by itself: it finished. */
  start(song: Song) {
    this.close('finished')
    const at = this.now()
    this.where = this.page()
    this.plays.push({
      ...song,
      title: song.title.slice(0, 200),
      channel: song.channel.slice(0, 120),
      query: song.query ? song.query.slice(0, 120) : null,
      key: randomKey(),
      began: at,
      played: 0,
      since: at,
      ended: null,
      changed: true,
    })
  }

  /** Sound again, after a pause or buffering. */
  resume() {
    const play = this.open()
    if (play && play.since === null) play.since = this.now()
  }

  /** Paused, buffering or waiting: the clock stops. */
  hold() {
    const play = this.open()
    if (!play || play.since === null) return
    play.played += this.now() - play.since
    play.since = null
    play.changed = true
  }

  /** The song playing now ends, and how. */
  close(how: PlayEnding) {
    const play = this.open()
    if (!play) return
    this.hold()
    play.ended = how
    play.changed = true
  }

  /** A title learnt after the song began (YouTube names it a moment later). */
  name(video: string, title: string, channel: string) {
    const play = this.open()
    if (!play || play.video !== video || play.title || !title) return
    play.title = title.slice(0, 200)
    play.channel = channel.slice(0, 120)
    play.changed = true
  }

  /** A search the student settled on (typed and left for a moment). */
  searched(query: string) {
    const q = query.trim().slice(0, 120)
    if (!q || this.searches[this.searches.length - 1]?.q === q) return
    this.where = this.page()
    this.searches.push({ q, at: this.now() })
    if (this.searches.length > MAX_SEARCHES) this.searches.shift()
  }

  /** What there is to report now, marked as reported; null when there is nothing new. */
  take(): MusicReport | null {
    const at = this.now()
    const plays: PlayReport[] = []
    for (const play of this.plays) {
      if (!play.changed && play.since === null) continue
      const seconds = Math.round((play.played + (play.since === null ? 0 : at - play.since)) / 1000)
      if (seconds < MIN_SECONDS) continue
      plays.push({
        key: play.key,
        video: play.video,
        title: play.title,
        channel: play.channel,
        source: play.source,
        station: play.station,
        query: play.query,
        ago: Math.round((at - play.began) / 1000),
        seconds,
        ended: play.ended,
      })
    }
    const searches = this.searches.map((search) => ({ q: search.q, ago: Math.round((at - search.at) / 1000) }))
    for (const play of this.plays) play.changed = false
    // An ended play has said all it will; one still open stays, to be reported again as it grows.
    this.plays = this.plays.filter((play) => play.ended === null)
    this.searches = []
    if (plays.length === 0 && searches.length === 0) return null
    return { page: this.where ?? this.page(), plays: plays.slice(-MAX_PLAYS), searches }
  }

  /** Sends what is new. `gap`: not if a report went less than this long ago (milliseconds). */
  report(leaving: boolean, gap = 0) {
    if (this.now() - this.sentAt < gap) return
    const report = this.take()
    if (!report) return
    this.sentAt = this.now()
    this.send(report, leaving)
  }
}
