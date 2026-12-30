'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Reddit_Sans } from 'next/font/google'
import { MusicNotes } from '@/components/ui/icons'
import { SETTLED_MS, SHOW_PLAYER } from '@/lib/music/config'
import { HIDDEN_GAP_MS, Listening, REPORT_EVERY_MS, type PlayEnding, type PlaySource } from '@/lib/music/listening'
import type { Hit } from '@/lib/music/search'
import { parseMusicLink, type MusicSource } from '@/lib/music/youtube'
import { useStage } from '@/lib/music/stage'
import { RESUME_FOR_MS, RESUME_KEY, type Resume } from '@/lib/music/resume'
import './music.css'
import { HELLO_KEY, MusicHello } from './MusicHello'

// Reddit Sans is a variable font: one file holds every weight (a list of five separate weights fails the production build).
const reddit = Reddit_Sans({ subsets: ['latin'], display: 'swap' })

/**
 * Optional study music for the practice screens: a button in the header opens a panel at the side.
 *
 *  - Off until pressed. Nothing from YouTube loads, and nothing plays, until the student picks a song or pastes a link, so
 *    a page costs nothing for someone who does not want music.
 *  - The sound is YouTube's: its own embedded player, controlled through YouTube's IFrame Player API, so the songs, their
 *    licences and any ads stay YouTube's. The panel always says what is playing.
 *  - The panel: the song (its artwork's colours behind it), its wave, the buttons (shuffle, previous, play, next, repeat),
 *    the volume, a focus timer and what plays next; under it the library: Search, Liked, Recent and a YouTube link.
 *  - Liked songs, recently played songs, pasted links, the volume, shuffle and repeat are kept on this device.
 *  - It lives once, at the root of the site (MusicRoot), so a song plays on from one paper to the next and back; a practice
 *    screen only hands it its places (MusicSlot). Closing the panel keeps the music going, in a small card: fixed beside the
 *    question when the screen is at its normal size; over the question numbers when there is no room beside it (zoomed in, a
 *    narrow window); in the corner on any other page. Floating, it can be dragged anywhere.
 *    Only Stop ends it. A full reload picks the song up again where it was.
 *  - The phone's lock screen and the keyboard's media keys show the song and work its buttons (Media Session), where the
 *    browser allows it.
 *  - What a signed-in student plays, for how long and how it ends, and what they search for, is recorded for the site's
 *    admins (src/lib/music/listening.ts, /admin/music).
 */

const KEY = 'qs-focus-music'
const LIKED_KEY = 'qs-music-liked'
const RECENT_KEY = 'qs-music-recent'
const LINKS_KEY = 'qs-music-links'
const FLOAT_KEY = 'qs-music-card-at'
const CUSTOM = 'custom'
const IFRAME_API = 'https://www.youtube.com/iframe_api'

// The parts of YouTube's IFrame Player API used here.
interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  nextVideo(): void
  previousVideo(): void
  loadVideoById(videoId: string): void
  setVolume(volume: number): void
  setLoop(loop: boolean): void
  setShuffle(shuffle: boolean): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getDuration(): number
  getPlayerState(): number
  getVideoData(): { title?: string; author?: string; video_id?: string }
  destroy(): void
}
interface YTEvent {
  data: number
  target: YTPlayer
}
interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      width: number
      height: number
      videoId?: string
      playerVars: Record<string, string | number>
      events: {
        onReady: (event: YTEvent) => void
        onStateChange: (event: YTEvent) => void
        onError: (event: YTEvent) => void
      }
    },
  ) => YTPlayer
}
declare global {
  interface Window {
    YT?: YTNamespace
    onYouTubeIframeAPIReady?: () => void
  }
}

const PLAYING = 1
const ENDED = 0
const PAUSED = 2
const BUFFERING = 3
/** YouTube's refusals: 101 and 150 mean the owner does not allow the video to be played on other sites. */
const NOT_ALLOWED = new Set([101, 150])

/** One tap to a search: the artists students ask for most. */
const QUICK = ['Arijit Singh', 'Karan Aujla', 'AP Dhillon', 'Diljit Dosanjh', 'Talwiinder', 'Honey Singh', 'Jubin Nautiyal', 'Punjabi', 'Lo-fi']

let apiLoading: Promise<YTNamespace> | null = null
function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  apiLoading ??= new Promise<YTNamespace>((resolve, reject) => {
    const before = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      before?.()
      if (window.YT) resolve(window.YT)
    }
    const script = document.createElement('script')
    script.src = IFRAME_API
    script.async = true
    script.onerror = () => {
      apiLoading = null
      reject(new Error('YouTube could not be loaded'))
    }
    document.head.appendChild(script)
  })
  return apiLoading
}

interface Prefs {
  /** The last link pasted. */
  link: string
  /** 0 to 100. */
  volume: number
  shuffle: boolean
  /** 0 off, 1 the whole list, 2 this song. */
  repeat: 0 | 1 | 2
}

const DEFAULTS: Prefs = { link: '', volume: 40, shuffle: false, repeat: 0 }

function readPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null
    if (!saved) return DEFAULTS
    const volume = typeof saved.volume === 'number' && saved.volume >= 0 && saved.volume <= 100 ? saved.volume : DEFAULTS.volume
    return {
      link: typeof saved.link === 'string' ? saved.link.slice(0, 300) : '',
      volume,
      shuffle: saved.shuffle === true,
      repeat: saved.repeat === 1 || saved.repeat === 2 ? saved.repeat : 0,
    }
  } catch {
    return DEFAULTS
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private windows and blocked storage: it just is not remembered.
  }
}

/** A song as the library keeps it. */
interface Song {
  id: string
  title: string
  author: string
  seconds?: number
}

/** A pasted link, with the song it played once it has played. */
interface SavedLink {
  url: string
  id?: string
  title?: string
  author?: string
}

function readList<T>(key: string, keep: (item: unknown) => item is T, max: number): T[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return Array.isArray(saved) ? saved.filter(keep).slice(0, max) : []
  } catch {
    return []
  }
}
const isSong = (item: unknown): item is Song =>
  typeof item === 'object' && item !== null && typeof (item as Song).id === 'string' && typeof (item as Song).title === 'string'
const isLink = (item: unknown): item is SavedLink => typeof item === 'object' && item !== null && typeof (item as SavedLink).url === 'string'

interface NowPlaying {
  title: string
  author: string
  videoId: string
}

function clockText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** A video's title without what the labels add to it: "Kesariya - Brahmastra | Ranbir Kapoor ... | 4K" reads "Kesariya - Brahmastra". */
function cleanTitle(title: string): string {
  const first = title.split(/\s[|｜]\s?/)[0] ?? title
  const plain = first
    .replace(/[([](?:[^)\]]*\b(?:official|video|lyric|lyrics|audio|4k|hd|full song|music video|visualizer)\b[^)\]]*)[)\]]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return plain || title
}

const cover = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`

function shuffled<T>(list: T[]): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** The song's wave: a steady shape made from its id (YouTube gives no sound to measure), taller in the middle. */
const WAVE_BARS = 52
function waveOf(seed: string): number[] {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return Array.from({ length: WAVE_BARS }, (_, k) => {
    hash = (hash * 1103515245 + 12345) >>> 0
    const swell = Math.sin((Math.PI * (k + 0.5)) / WAVE_BARS) * 0.55 + 0.45
    return Math.max(0.18, swell * (0.45 + (hash % 1000) / 1800))
  })
}

/** The artwork's strongest colour, as "r, g, b", or null when it cannot be read. */
function accentOf(img: HTMLImageElement): string | null {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 24
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(img, 0, 0, 24, 24)
    const data = context.getImageData(0, 0, 24, 24).data
    let best: number[] | null = null
    let score = -1
    for (let k = 0; k < data.length; k += 4) {
      const [r, g, b] = [data[k], data[k + 1], data[k + 2]]
      const high = Math.max(r, g, b)
      const low = Math.min(r, g, b)
      const light = (r + g + b) / 3
      const value = (high ? (high - low) / high : 0) * (light > 60 && light < 210 ? 1 : 0.3)
      if (value > score) {
        score = value
        best = [r, g, b]
      }
    }
    return best && score > 0.25 ? best.join(', ') : null
  } catch {
    return null
  }
}

const HINT_KEY = 'qs-music-hint'

type Tab = 'search' | 'liked' | 'recent' | 'link' | 'next'
const TABS: Tab[] = ['search', 'liked', 'recent', 'link']
type Timer = { end: number; total: number } | 'song' | null
type PlayerState = 'idle' | 'loading' | 'playing' | 'paused' | 'tap' | 'blocked' | 'failed'

/** `hint`: show the one-time note under the button (the practice screen, not a timed exam). */
/**
 * `slot`: where the small now-playing card goes while the panel is closed (an element of the screen): the free strip beside
 * the question, or the left section of an OPPE paper; `slotLayout` is how it is set out there.
 */
/**
 * `otherOpen` and `onOpen`: another panel that takes the same place on the screen (the discussion). Only one is open at a
 * time: when the other opens, this panel closes (the music plays on); when this one opens, `onOpen` closes the other.
 */
export function FocusMusic() {
  const { anchor, hint, slot, slotLayout, otherOpen, onOpen } = useStage()
  const panelId = useId()
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<YTPlayer | null>(null)
  const startTimer = useRef<number | undefined>(undefined)
  const volume = useRef(DEFAULTS.volume)
  const [open, setOpen] = useState(false)
  // The other panel opening closes this one (adjusted while rendering, as React advises, not in an effect).
  const [otherWasOpen, setOtherWasOpen] = useState(otherOpen)
  if (otherOpen !== otherWasOpen) {
    setOtherWasOpen(otherOpen)
    if (otherOpen) setOpen(false)
  }
  // No practice screen (the student went back, or on to another page): no button and no panel; the music plays on.
  if (!anchor && open) setOpen(false)
  // The greeting, the first time the panel opens in this tab (MusicHello).
  const [hello, setHello] = useState(false)
  function show() {
    try {
      if (!sessionStorage.getItem(HELLO_KEY)) {
        sessionStorage.setItem(HELLO_KEY, '1')
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setHello(true)
      }
    } catch {
      // Storage off: no greeting rather than one every time.
    }
    setOpen(true)
    onOpen?.()
  }
  // Read on the client only. Nothing drawn while the panel is closed depends on it, so the server's markup and the first
  // client render still agree.
  const [prefs, setPrefs] = useState<Prefs>(() => (typeof window === 'undefined' ? DEFAULTS : readPrefs()))
  const [draft, setDraft] = useState(() => (typeof window === 'undefined' ? '' : readPrefs().link))
  const [liked, setLiked] = useState<Song[]>(() => (typeof window === 'undefined' ? [] : readList(LIKED_KEY, isSong, 300)))
  const [recent, setRecent] = useState<Song[]>(() => (typeof window === 'undefined' ? [] : readList(RECENT_KEY, isSong, 30)))
  const [links, setLinks] = useState<SavedLink[]>(() => (typeof window === 'undefined' ? [] : readList(LINKS_KEY, isLink, 12)))
  const [state, setState] = useState<PlayerState>('idle')
  const [now, setNow] = useState<NowPlaying | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [isList, setIsList] = useState(false)
  const queue = useRef<string[]>([])
  // Every song of the current pick, in its order, so Repeat can start the list again.
  const order = useRef<string[]>([])
  // What is known of the songs in the lists shown, for Up next, Liked and Recent.
  const known = useRef<Map<string, Song>>(new Map())
  // How many times the music has been stopped (a new pick stops the last one first).
  const stops = useRef(0)
  // The songs already played from the queue (for Previous), and the one playing now.
  const past = useRef<string[]>([])
  const nowId = useRef<string | null>(null)
  // The record of what is played (src/lib/music/listening.ts), and how the songs of the current pick were chosen: the
  // first is the one picked, the rest of a search's results play on after it.
  const listening = useRef<Listening | null>(null)
  const origin = useRef<{ source: PlaySource; station: string | null; query: string | null; first: boolean }>({
    source: 'search',
    station: null,
    query: null,
    first: true,
  })
  const [queueLeft, setQueueLeft] = useState(0)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [searched, setSearched] = useState(false)
  const [hinting, setHinting] = useState<{ top: number; left: number; width: number; caret: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [clock, setClock] = useState({ at: 0, total: 0 })
  // While the wave is being dragged it follows the finger, not the song.
  const [scrub, setScrub] = useState<number | null>(null)
  const [tab, setTab] = useState<Tab>('search')
  const [timer, setTimer] = useState<Timer>(null)
  const [timerMenu, setTimerMenu] = useState(false)
  const [tickNow, setTickNow] = useState(0)
  const [focus, setFocus] = useState(0)
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null)
  const [burst, setBurst] = useState(0)
  const [accent, setAccent] = useState('120, 120, 128')
  const [drag, setDrag] = useState<number | null>(null)
  const dragFrom = useRef<number | null>(null)
  // Where the floating card has been dragged to (kept on this device), and the drag under way.
  const floatEl = useRef<HTMLDivElement>(null)
  const [floatAt, setFloatAt] = useState<{ x: number; y: number } | null>(() => {
    if (typeof window === 'undefined') return null
    try {
      const saved = JSON.parse(localStorage.getItem(FLOAT_KEY) ?? 'null') as { x: number; y: number } | null
      return saved && typeof saved.x === 'number' && typeof saved.y === 'number' ? saved : null
    } catch {
      return null
    }
  })
  const floatDrag = useRef<{ dx: number; dy: number; startX: number; startY: number } | null>(null)
  const floatMoved = useRef(false)
  const latestFloat = useRef<{ x: number; y: number } | null>(null)
  // Where to start the first song, when it is picked up again after a reload.
  const resumeAt = useRef<number | null>(null)
  // The latest values, for YouTube's callbacks (they were made when the song started).
  const repeatRef = useRef(prefs.repeat)
  const timerRef = useRef<Timer>(null)

  useEffect(() => {
    volume.current = prefs.volume
    repeatRef.current = prefs.repeat
  }, [prefs.volume, prefs.repeat])
  useEffect(() => {
    timerRef.current = timer
  }, [timer])

  // The song's position, read twice a second while it plays.
  useEffect(() => {
    if (state !== 'playing' && state !== 'paused') return
    const read = () => {
      const current = player.current
      if (!current) return
      setClock({
        at: current.getCurrentTime() || 0,
        total: current.getDuration() || 0,
      })
    }
    read()
    if (state !== 'playing') return
    const timer = window.setInterval(read, 500)
    return () => window.clearInterval(timer)
  }, [state, now?.videoId])

  // The focus count: how long music has played on this screen.
  useEffect(() => {
    if (state !== 'playing') return
    const every = window.setInterval(() => setFocus((seconds) => seconds + 1), 1000)
    return () => window.clearInterval(every)
  }, [state])

  // The focus timer: the music pauses when it runs out.
  useEffect(() => {
    if (!timer || timer === 'song') return
    const every = window.setInterval(() => {
      const left = timer.end - Date.now()
      setTickNow(Date.now())
      if (left <= 0) {
        player.current?.pauseVideo()
        setTimer(null)
        say('Time for a break')
      }
    }, 1000)
    return () => window.clearInterval(every)
  }, [timer])

  // The toast goes by itself.
  useEffect(() => {
    if (!toast) return
    const away = window.setTimeout(() => setToast(null), 1500)
    return () => window.clearTimeout(away)
  }, [toast])

  // The colour of the song's artwork, for the player behind it.
  useEffect(() => {
    if (!now?.videoId) return
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const colour = accentOf(img)
      if (colour) setAccent(colour)
    }
    img.src = `https://i.ytimg.com/vi/${now.videoId}/mqdefault.jpg`
  }, [now?.videoId])

  // The lock screen and the media keys: the song, its artwork, and the buttons.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !now?.videoId) return
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: cleanTitle(now.title),
        artist: now.author,
        album: 'Quiz Space study music',
        artwork: [{ src: cover(now.videoId), sizes: '480x360', type: 'image/jpeg' }],
      })
    } catch {
      // Not supported here.
    }
  }, [now])
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    const session = navigator.mediaSession
    try {
      session.playbackState = state === 'playing' ? 'playing' : state === 'paused' ? 'paused' : 'none'
      session.setActionHandler('play', () => player.current?.playVideo())
      session.setActionHandler('pause', () => player.current?.pauseVideo())
      session.setActionHandler('nexttrack', () => nextSong())
      session.setActionHandler('previoustrack', () => prevSong())
    } catch {
      // Not supported here.
    }
  })

  // A short note under the button, once per device: it appears a couple of seconds after the practice screen opens and goes
  // on any press, on Escape, when the panel is opened, or by itself.
  useEffect(() => {
    if (!hint) return
    try {
      if (localStorage.getItem(HINT_KEY) === '1') return
    } catch {
      return
    }
    const show = window.setTimeout(() => {
      // Not on top of another announcement: it waits for the next visit.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      try {
        localStorage.setItem(HINT_KEY, '1')
      } catch {
        // Blocked storage: it may show again next time, which is acceptable.
      }
      const rect = button.current?.getBoundingClientRect()
      if (!rect) return
      // Under the button, kept inside the screen, with its pointer on the icon.
      const width = Math.min(240, window.innerWidth - 24)
      const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))
      setHinting({ top: rect.bottom + 10, left, width, caret: Math.max(14, Math.min(width - 24, rect.left + rect.width / 2 - left - 5)) })
    }, 2500)
    return () => window.clearTimeout(show)
  }, [hint])

  useEffect(() => {
    if (!hinting) return
    const hide = () => setHinting(null)
    const away = window.setTimeout(hide, 9000)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide()
    }
    document.addEventListener('pointerdown', hide)
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(away)
      document.removeEventListener('pointerdown', hide)
      document.removeEventListener('keydown', onKey)
    }
  }, [hinting])

  // The record goes to the server every few minutes, when the screen is hidden (at most once a minute), and when the page
  // is closed or left.
  useEffect(() => {
    const every = window.setInterval(() => listening.current?.report(false), REPORT_EVERY_MS)
    const onHidden = () => {
      if (document.visibilityState === 'hidden') listening.current?.report(true, HIDDEN_GAP_MS)
    }
    const onLeave = () => {
      listening.current?.close('left')
      listening.current?.report(true)
      saveRef.current()
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onLeave)
    return () => {
      window.clearInterval(every)
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onLeave)
    }
  }, [])

  // A song that was playing when the last page went away (a reload, a full page load) starts again where it was.
  useEffect(() => {
    let saved: Resume | null = null
    try {
      saved = JSON.parse(sessionStorage.getItem(RESUME_KEY) ?? 'null') as Resume | null
      sessionStorage.removeItem(RESUME_KEY)
    } catch {
      saved = null
    }
    if (!saved || Date.now() - saved.saved > RESUME_FOR_MS || !saved.id) return
    learn(saved.songs)
    resumeAt.current = saved.at
    const first = songOf(saved.id, { title: saved.title, author: saved.author })
    void begin(`song:${saved.id}`, { kind: 'video', id: saved.id }, saved.queue, first, saved.order)
    // Mounted once for the whole site: this runs on its first load only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The player is never taken away while the site is open; this only tidies up if it is.
  useEffect(
    () => () => {
      listening.current?.close('left')
      listening.current?.report(true)
      window.clearTimeout(startTimer.current)
      try {
        player.current?.destroy()
      } catch {
        // Already gone.
      }
      player.current = null
    },
    [],
  )

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (timerMenu) setTimerMenu(false)
      else setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, timerMenu])

  // The search box: asks our own server, which answers from its catalogue (no YouTube request), a moment after typing
  // stops. When that finds little, it asks once more after the typing has settled, letting the server try YouTube's own
  // search (which costs the site's daily quota, so never for a half-typed word).
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    let again = 0
    const ask = (live: boolean) =>
      fetch(`/api/music/search?q=${encodeURIComponent(query)}${live ? '&live=1' : ''}`, {
        signal: controller.signal,
      })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
        .then((body: { results: Hit[]; searched: boolean; few?: boolean }) => {
          setHits(body.results)
          setSearched(body.searched)
          if (!live && body.searched && body.few) again = window.setTimeout(() => ask(true), SETTLED_MS)
        })
        .catch(() => {
          // Aborted by the next keystroke, or offline: keep what is shown.
        })
    const timer = window.setTimeout(() => ask(false), query ? 250 : 0)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(again)
      controller.abort()
    }
  }, [open, query])

  // A search goes in the record once the typing has stopped for a moment, not at every letter.
  useEffect(() => {
    if (!open || !query.trim()) return
    const timer = window.setTimeout(() => (listening.current ??= new Listening()).searched(query), 1500)
    return () => window.clearTimeout(timer)
  }, [open, query])

  function saveResume() {
    const id = nowId.current
    const current = player.current
    if (!id || !current || isList || current.getPlayerState() !== PLAYING) return
    const ids = [id, ...queue.current, ...order.current]
    const resume: Resume = {
      id,
      title: now?.title ?? '',
      author: now?.author ?? '',
      at: current.getCurrentTime() || 0,
      queue: queue.current.slice(0, 100),
      order: order.current.slice(0, 100),
      songs: [...new Set(ids)].map((entry) => known.current.get(entry)).filter((song): song is Song => Boolean(song)).slice(0, 200),
      saved: Date.now(),
    }
    try {
      sessionStorage.setItem(RESUME_KEY, JSON.stringify(resume))
    } catch {
      // Blocked storage: the song is not picked up again.
    }
  }

  // The page-hide handler was made once; it saves through this, which always holds the latest.
  const saveRef = useRef(saveResume)
  useEffect(() => {
    saveRef.current = saveResume
  })

  function say(text: string) {
    setToast({ text, key: Date.now() })
  }

  function remember(next: Partial<Prefs>) {
    const merged = { ...prefs, ...next }
    setPrefs(merged)
    writeJson(KEY, merged)
  }

  function learn(songs: Song[]) {
    for (const song of songs) known.current.set(song.id, song)
  }

  function songOf(id: string, fallback?: Partial<Song>): Song {
    return known.current.get(id) ?? { id, title: fallback?.title ?? '', author: fallback?.author ?? '', seconds: fallback?.seconds }
  }

  /** A song that began to play goes to the top of Recent. */
  function played(song: Song) {
    if (!song.title) return
    setRecent((list) => {
      const next = [song, ...list.filter((entry) => entry.id !== song.id)].slice(0, 30)
      writeJson(RECENT_KEY, next)
      return next
    })
  }

  const isLiked = (id: string | undefined) => Boolean(id && liked.some((song) => song.id === id))

  function toggleLike() {
    if (!now?.videoId) return
    const song = songOf(now.videoId, { title: now.title, author: now.author })
    setLiked((list) => {
      const had = list.some((entry) => entry.id === song.id)
      const next = had ? list.filter((entry) => entry.id !== song.id) : [{ ...song, title: song.title || now.title, author: song.author || now.author }, ...list].slice(0, 300)
      writeJson(LIKED_KEY, next)
      say(had ? 'Removed from Liked' : 'Added to Liked')
      if (!had) setBurst(Date.now())
      return next
    })
  }

  /** `how`: what the record says of the song playing, if one is: stopped by the student, or skipped for another pick. */
  function stop(how: PlayEnding = 'stopped') {
    stops.current++
    listening.current?.close(how)
    window.clearTimeout(startTimer.current)
    try {
      player.current?.destroy()
    } catch {
      // Already gone.
    }
    player.current = null
    if (host.current) host.current.replaceChildren()
    setNow(null)
    setState('idle')
    setClock({ at: 0, total: 0 })
    setScrub(null)
    setIsList(false)
    queue.current = []
    order.current = []
    past.current = []
    nowId.current = null
    setQueueLeft(0)
  }

  async function begin(id: string, source: MusicSource, following: string[] = [], first?: Song, wholeOrder?: string[]) {
    stop('skipped')
    const searchedFor = query.trim()
    origin.current =
      id === CUSTOM
        ? { source: 'link', station: null, query: null, first: true }
        : { source: searchedFor ? 'search' : 'popular', station: null, query: searchedFor || null, first: true }
    queue.current = following
    order.current = wholeOrder ?? (first ? [first.id, ...following] : following)
    setQueueLeft(following.length)
    if (first) {
      setNow({ title: first.title, author: first.author, videoId: first.id })
      nowId.current = first.id
    }
    setProblem(null)
    setState('loading')
    setIsList(source.kind === 'playlist')
    let yt: YTNamespace
    try {
      yt = await loadApi()
    } catch {
      setState('failed')
      setProblem('YouTube could not be reached. Check your connection and try again.')
      return
    }
    if (!host.current) return
    const mount = document.createElement('div')
    host.current.appendChild(mount)
    player.current = new yt.Player(mount, {
      width: SHOW_PLAYER ? 356 : 200,
      height: 200,
      videoId: source.kind === 'video' ? source.id : undefined,
      playerVars: {
        autoplay: 1,
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        controls: SHOW_PLAYER ? 1 : 0,
        enablejsapi: 1,
        origin: window.location.origin,
        ...(source.kind === 'playlist' ? { listType: 'playlist', list: source.id } : {}),
      },
      events: {
        onReady: (event) => {
          event.target.setVolume(volume.current)
          if (source.kind === 'playlist') {
            try {
              event.target.setShuffle(prefs.shuffle)
              event.target.setLoop(repeatRef.current === 1)
            } catch {
              // An older player: the playlist plays in order.
            }
          }
          event.target.playVideo()
          // A browser may refuse to start sound that did not begin with a press; then one press starts it.
          startTimer.current = window.setTimeout(() => {
            const current = player.current?.getPlayerState()
            if (current !== PLAYING && current !== BUFFERING) setState('tap')
          }, 2500)
        },
        onStateChange: (event) => {
          const data = event.target.getVideoData()
          if (data?.video_id) nowId.current = data.video_id
          if (data?.video_id)
            setNow({
              title: data.title || songOf(data.video_id).title,
              author: data.author || songOf(data.video_id).author,
              videoId: data.video_id,
            })
          // The record: a song is a new play when a new video first sounds, and its clock runs only while it sounds.
          const heard = (listening.current ??= new Listening())
          if (event.data === PLAYING && data?.video_id) {
            if (heard.current !== data.video_id) {
              const from = origin.current
              heard.start({
                video: data.video_id,
                title: data.title ?? '',
                channel: data.author ?? '',
                source: from.first || (from.source !== 'search' && from.source !== 'popular') ? from.source : 'up-next',
                station: from.station,
                query: from.query,
              })
              const song = songOf(data.video_id, { title: data.title, author: data.author })
              played({ ...song, title: song.title || data.title || '', author: song.author || data.author || '' })
              if (from.source === 'link' && from.first) {
                setLinks((list) => {
                  const next = list.map((entry, at) =>
                    at === 0 ? { ...entry, id: data.video_id, title: data.title ?? entry.title, author: data.author ?? entry.author } : entry,
                  )
                  writeJson(LINKS_KEY, next)
                  return next
                })
              }
              from.first = false
            } else heard.resume()
          } else if (event.data !== PLAYING) heard.hold()
          if (data?.video_id && data.title) heard.name(data.video_id, data.title, data.author ?? '')
          if (event.data === ENDED) heard.close('finished')
          if (event.data === PLAYING) {
            window.clearTimeout(startTimer.current)
            if (resumeAt.current !== null) {
              const from = resumeAt.current
              resumeAt.current = null
              if (from > 3) event.target.seekTo(from, true)
            }
            setState('playing')
          } else if (event.data === PAUSED) {
            setState('paused')
          } else if (event.data === ENDED) {
            // The focus timer set to the end of this song: it stops here.
            if (timerRef.current === 'song') {
              setTimer(null)
              setState('paused')
              say('Time for a break')
              return
            }
            // Repeat this song.
            if (repeatRef.current === 2) {
              event.target.seekTo(0, true)
              event.target.playVideo()
              return
            }
            if (source.kind === 'playlist') return
            // Repeat the list: it starts again from its first song.
            if (queue.current.length === 0 && repeatRef.current === 1 && order.current.length > 1) {
              queue.current = [...order.current]
              past.current = []
            }
            // The song finished: the next one from the list it was picked from.
            const next = queue.current.shift()
            setQueueLeft(queue.current.length)
            if (next) {
              if (nowId.current) past.current.push(nowId.current)
              event.target.loadVideoById(next)
            }
          }
        },
        onError: (event) => {
          if (NOT_ALLOWED.has(event.data)) {
            // Its owner does not let other sites play it: on a list, move on to the next song.
            if (source.kind === 'playlist') {
              event.target.nextVideo()
              return
            }
            if (queue.current.length > 0) {
              const next = queue.current.shift()
              setQueueLeft(queue.current.length)
              if (next) event.target.loadVideoById(next)
              return
            }
            setState('blocked')
            setProblem('The owner of that video does not allow it to be played here. Pick another.')
            return
          }
          setState('failed')
          setProblem('That one could not be played. Pick another.')
        },
      },
    })
  }

  /** Plays a list from one of its songs; the rest follow, mixed when Shuffle is on. */
  function playList(list: Song[], at: number) {
    const picked = list[at]
    if (!picked) return
    learn(list)
    const rest = list.filter((_, index) => index !== at).map((song) => song.id)
    const following = prefs.shuffle ? shuffled(rest) : list.slice(at + 1).map((song) => song.id)
    void begin(`song:${picked.id}`, { kind: 'video', id: picked.id }, following, picked)
  }

  function playAll(list: Song[], mix: boolean) {
    if (!list.length) return
    if (mix !== prefs.shuffle) remember({ shuffle: mix })
    const ordered = mix ? shuffled(list) : list
    learn(ordered)
    const [first, ...rest] = ordered
    void begin(`song:${first.id}`, { kind: 'video', id: first.id }, rest.map((song) => song.id), first)
  }

  function nextSong() {
    if (isList) {
      listening.current?.close('skipped')
      player.current?.nextVideo()
      return
    }
    if (queue.current.length === 0 && prefs.repeat === 1 && order.current.length > 1) {
      queue.current = [...order.current]
      past.current = []
    }
    const next = queue.current.shift()
    setQueueLeft(queue.current.length)
    if (next) {
      listening.current?.close('skipped')
      if (nowId.current) past.current.push(nowId.current)
      player.current?.loadVideoById(next)
    }
  }

  /** Like the phone's Previous: from the first seconds of a song it goes back one; later in the song it starts it over. */
  function prevSong() {
    const current = player.current
    if (!current) return
    const restart = clock.at > 3 || (!isList && past.current.length === 0)
    if (restart) {
      current.seekTo(0, true)
      setClock((c) => ({ ...c, at: 0 }))
      return
    }
    if (isList) {
      listening.current?.close('skipped')
      current.previousVideo()
      return
    }
    const back = past.current.pop()
    if (!back) return
    listening.current?.close('skipped')
    // The song being left goes back to the front of the queue, so Next returns to it.
    if (nowId.current) queue.current.unshift(nowId.current)
    setQueueLeft(queue.current.length)
    current.loadVideoById(back)
  }

  function toggleShuffle() {
    const on = !prefs.shuffle
    remember({ shuffle: on })
    if (isList) {
      try {
        player.current?.setShuffle(on)
      } catch {
        // An older player.
      }
    } else if (on) {
      queue.current = shuffled(queue.current)
    } else {
      // Back to the list's own order, from the song playing.
      const at = order.current.indexOf(nowId.current ?? '')
      queue.current = at >= 0 ? order.current.slice(at + 1) : queue.current
      setQueueLeft(queue.current.length)
    }
    say(on ? 'Shuffle on' : 'Shuffle off')
  }

  function cycleRepeat() {
    const next = ((prefs.repeat + 1) % 3) as 0 | 1 | 2
    remember({ repeat: next })
    if (isList) {
      try {
        player.current?.setLoop(next === 1)
      } catch {
        // An older player.
      }
    }
    say(['Repeat off', 'Repeat all', 'Repeat this song'][next])
  }

  function setFocusTimer(choice: number | 'song' | 'off') {
    setTimerMenu(false)
    if (choice === 'off') {
      setTimer(null)
      return
    }
    if (choice === 'song') {
      setTimer('song')
      say('Stops after this song')
      return
    }
    setTimer({ end: Date.now() + choice * 60_000, total: choice * 60 })
    setTickNow(Date.now())
    say(`Music stops in ${choice} min`)
  }

  function playLink() {
    const source = parseMusicLink(draft)
    if (!source) {
      setProblem('That is not a YouTube video or playlist link.')
      return
    }
    const url = draft.trim()
    remember({ link: url })
    setLinks((list) => {
      const next = [{ url }, ...list.filter((entry) => entry.url !== url)].slice(0, 12)
      writeJson(LINKS_KEY, next)
      return next
    })
    void begin(CUSTOM, source)
  }

  function louder(next: number) {
    remember({ volume: next })
    player.current?.setVolume(next)
  }

  function seekTo(seconds: number) {
    player.current?.seekTo(seconds, true)
    setClock((c) => ({ ...c, at: seconds }))
    setScrub(null)
  }

  /** The card kept inside the window, whatever its size now. */
  function insideWindow(x: number, y: number) {
    const card = floatEl.current?.getBoundingClientRect()
    const width = card?.width ?? 232
    const height = card?.height ?? 120
    return {
      x: Math.round(Math.min(Math.max(8, x), window.innerWidth - width - 8)),
      y: Math.round(Math.min(Math.max(8, y), window.innerHeight - height - 8)),
    }
  }
  // A drag follows the pointer through the whole window, so it carries on when the card leaves its place for the floating one.
  function onFloatDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const card = event.currentTarget.getBoundingClientRect()
    floatDrag.current = { dx: event.clientX - card.left, dy: event.clientY - card.top, startX: event.clientX, startY: event.clientY }
    floatMoved.current = false
    const move = (moved: PointerEvent) => {
      const drag = floatDrag.current
      if (!drag) return
      if (!floatMoved.current && Math.hypot(moved.clientX - drag.startX, moved.clientY - drag.startY) < 5) return
      floatMoved.current = true
      const at = insideWindow(moved.clientX - drag.dx, moved.clientY - drag.dy)
      latestFloat.current = at
      setFloatAt(at)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      floatDrag.current = null
      if (floatMoved.current && latestFloat.current) writeJson(FLOAT_KEY, latestFloat.current)
      // A click may follow the release; it is swallowed once, then presses work again.
      window.setTimeout(() => (floatMoved.current = false), 0)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  function swallowDragClick(event: React.MouseEvent) {
    // The end of a drag is not a press of the button it started on.
    if (floatMoved.current) {
      event.stopPropagation()
      event.preventDefault()
    }
  }


  // A smaller window (or a zoom) keeps the dragged card in sight.
  useEffect(() => {
    if (!floatAt) return
    const keep = () => setFloatAt((at) => (at ? insideWindow(at.x, at.y) : at))
    window.addEventListener('resize', keep)
    return () => window.removeEventListener('resize', keep)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floatAt === null])

  // Dragging the artwork sideways skips a song.
  function onArtDown(event: React.PointerEvent) {
    dragFrom.current = event.clientX
    setDrag(0)
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }
  function onArtMove(event: React.PointerEvent) {
    if (dragFrom.current === null) return
    setDrag(event.clientX - dragFrom.current)
  }
  function onArtUp() {
    const moved = drag ?? 0
    dragFrom.current = null
    setDrag(null)
    if (moved < -70) nextSong()
    else if (moved > 70) prevSong()
  }

  const live = state === 'playing' || state === 'paused' || state === 'loading' || state === 'tap'
  const canNext = isList || queueLeft > 0 || (prefs.repeat === 1 && order.current.length > 1)
  const playing = state === 'playing'
  const at = scrub ?? clock.at
  const progress = clock.total > 0 ? Math.min(1, at / clock.total) : 0
  const wave = waveOf(now?.videoId ?? 'quiz')
  const nextUp = queue.current[0]
  const timerLeft = timer && timer !== 'song' ? Math.max(0, (timer.end - (tickNow || Date.now())) / 1000) : 0
  const hitSongs: Song[] = hits.map((hit) => ({ id: hit.id, title: hit.title, author: hit.channel, seconds: hit.seconds }))
  const toggle = () => (playing ? player.current?.pauseVideo() : player.current?.playVideo())

  function rows(list: Song[], options: { rank?: boolean } = {}) {
    return (
      <div>
        {list.map((song, index) => {
          const current = now?.videoId === song.id && live
          return (
            <button
              key={`${song.id}-${index}`}
              type="button"
              onClick={() => playList(list, index)}
              className={`qm-row ${current ? 'qm-now' : ''}`}
              style={{ animationDelay: `${Math.min(index, 12) * 30}ms` }}
            >
              {options.rank ? <span className="qm-rk">{index + 1}</span> : null}
              <span className="qm-th">
                {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail; nothing to optimise */}
                <img src={cover(song.id)} alt="" loading="lazy" />
              </span>
              <span className="qm-tx">
                <span className="qm-t">{cleanTitle(song.title) || 'Song'}</span>
                <span className="qm-a">{song.author}</span>
              </span>
              <span className="qm-side">
                {current ? (
                  <span className={`qm-eq ${playing ? '' : 'qm-hold'}`} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                ) : song.seconds ? (
                  clockText(song.seconds)
                ) : null}
              </span>
            </button>
          )
        })}
      </div>
    )
  }

  function head(title: string, list: Song[]) {
    return (
      <div className="qm-head">
        <b>{title}</b>
        {list.length ? (
          <span className="qm-head-btns">
            <button type="button" className="qm-press" onClick={() => playAll(list, true)} aria-label="Shuffle all" title="Shuffle all">
              <ShuffleIcon size={15} />
            </button>
            <button type="button" className="qm-press qm-solid" onClick={() => playAll(list, false)} aria-label="Play all" title="Play all">
              <PlayIcon size={13} />
            </button>
          </span>
        ) : null}
      </div>
    )
  }

  function library() {
    if (tab === 'liked') {
      return liked.length ? (
        <>
          {head('Liked songs', liked)}
          {rows(liked)}
        </>
      ) : (
        <div className="qm-empty">
          <div className="qm-empty-icon">
            <HeartIcon size={28} filled />
          </div>
          Tap the heart on a song
        </div>
      )
    }
    if (tab === 'recent') {
      return recent.length ? (
        <>
          {head('Jump back in', recent)}
          {rows(recent)}
        </>
      ) : (
        <div className="qm-empty">
          <div className="qm-empty-icon">
            <ClockIcon size={28} />
          </div>
          Nothing played yet
        </div>
      )
    }
    if (tab === 'next') {
      const upcoming = queue.current.map((id) => songOf(id)).filter((song) => song.title)
      return (
        <>
          <div className="qm-head">
            <b>Up next</b>
            <button type="button" className="qm-press" onClick={() => setTab('search')}>
              Done
            </button>
          </div>
          {isList ? (
            <p className="qm-empty">Playing a YouTube playlist</p>
          ) : upcoming.length ? (
            <div>
              {upcoming.map((song, index) => (
                <button
                  key={`${song.id}-${index}`}
                  type="button"
                  className="qm-row"
                  style={{ animationDelay: `${Math.min(index, 12) * 30}ms` }}
                  onClick={() => {
                    // Jump to it: the songs before it are skipped.
                    queue.current = queue.current.slice(index)
                    nextSong()
                  }}
                >
                  <span className="qm-th">
                    {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail; nothing to optimise */}
                    <img src={cover(song.id)} alt="" loading="lazy" />
                  </span>
                  <span className="qm-tx">
                    <span className="qm-t">{cleanTitle(song.title)}</span>
                    <span className="qm-a">{song.author}</span>
                  </span>
                  <span className="qm-side">{song.seconds ? clockText(song.seconds) : null}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="qm-empty">Nothing after this song</p>
          )}
        </>
      )
    }
    if (tab === 'link') {
      const valid = Boolean(parseMusicLink(draft))
      const linkSongs: Song[] = links.filter((entry) => entry.id && entry.title).map((entry) => ({ id: entry.id!, title: entry.title!, author: entry.author ?? '' }))
      return (
        <>
          <form
            className="qm-paste"
            onSubmit={(event) => {
              event.preventDefault()
              playLink()
            }}
          >
            <div className="qm-paste-box">
              <svg className="shrink-0" width="34" height="24" viewBox="0 0 28 20" aria-label="YouTube" role="img">
                <path
                  fill="#FF0000"
                  d="M27.4 3.1A3.5 3.5 0 0 0 24.9.6C22.7 0 14 0 14 0S5.3 0 3.1.6A3.5 3.5 0 0 0 .6 3.1C0 5.3 0 10 0 10s0 4.7.6 6.9a3.5 3.5 0 0 0 2.5 2.5C5.3 20 14 20 14 20s8.7 0 10.9-.6a3.5 3.5 0 0 0 2.5-2.5C28 14.7 28 10 28 10s0-4.7-.6-6.9Z"
                />
                <path fill="#FFFFFF" d="M11.2 14.3 18.4 10l-7.2-4.3v8.6Z" />
              </svg>
              <input
                id={`${panelId}-link`}
                aria-label="A YouTube link"
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value)
                  setProblem(null)
                }}
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="Paste a YouTube link"
              />
            </div>
            <div className="qm-paste-acts">
              <button
                type="button"
                className="qm-press"
                onClick={async () => {
                  try {
                    const text = await navigator.clipboard.readText()
                    setDraft(text.trim())
                  } catch {
                    document.getElementById(`${panelId}-link`)?.focus()
                  }
                }}
              >
                <ClipIcon size={16} />
                Paste
              </button>
              <button type="submit" className="qm-press qm-solid" disabled={!valid}>
                <PlayIcon size={14} />
                Play
              </button>
            </div>
          </form>
          {linkSongs.length ? (
            <>
              {head('Your links', linkSongs)}
              {rows(linkSongs)}
            </>
          ) : null}
        </>
      )
    }
    // Search
    return (
      <>
        <div className="qm-srow">
          <label className="qm-search">
            <SearchIcon size={16} />
            <input
              id={`${panelId}-search`}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="Songs, artists"
              aria-label="Search a song or an artist"
            />
          </label>
          <button
            type="button"
            className={`qm-cancel ${query ? 'qm-on' : ''}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setQuery('')
              ;(document.activeElement as HTMLElement | null)?.blur()
            }}
          >
            Cancel
          </button>
        </div>
        <div className="qm-chips">
          {QUICK.map((name) => (
            <button key={name} type="button" className={query === name ? 'qm-on' : ''} onClick={() => setQuery(query === name ? '' : name)}>
              {name}
            </button>
          ))}
        </div>
        {searched && hits.length === 0 ? (
          <div className="qm-empty">
            Nothing found yet
            <div style={{ marginTop: 12 }}>
              <button type="button" className="qm-press" style={{ fontWeight: 600, color: 'var(--ink)' }} onClick={() => setTab('link')}>
                Paste a YouTube link instead
              </button>
            </div>
          </div>
        ) : (
          <>
            {head(searched ? 'Results' : 'Top songs', hitSongs)}
            {rows(hitSongs, { rank: !searched })}
          </>
        )}
      </>
    )
  }

  const tabIndex = TABS.indexOf(tab)
  const accentStyle = { ['--qm-acc' as string]: accent } as React.CSSProperties

  const musicButton = (
      <div className="relative shrink-0">
        <button
          ref={button}
          type="button"
          onClick={() => (open ? setOpen(false) : show())}
          aria-expanded={open}
          aria-controls={panelId}
          title="Study music"
          className={`relative flex h-10 items-center justify-center gap-2 rounded-control px-2.5 text-ui text-ink transition-colors hover:bg-surface-2 sm:px-3 ${open ? 'bg-surface-2' : ''}`}
        >
          <MusicNotes size={20} aria-hidden="true" />
          <span className="hidden lg:inline">Music</span>
          {state === 'playing' ? <span aria-hidden="true" className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-correct" /> : null}
          <span className="sr-only">{state === 'playing' ? 'Music is playing. Open its controls.' : 'Open the study music controls.'}</span>
        </button>
        {hinting && !open ? (
          <div
            role="status"
            style={{ top: hinting.top, left: hinting.left, width: hinting.width }}
            className="qs-hint pointer-events-none fixed z-50 rounded-control bg-ink px-3.5 py-3 text-left"
          >
            <span aria-hidden="true" style={{ left: hinting.caret }} className="absolute -top-1 h-2.5 w-2.5 rotate-45 rounded-[2px] bg-ink" />
            <p className="text-ui text-surface">Ad-free music while you study</p>
            <p className="mt-0.5 text-meta text-surface/65">Search any song, or paste a YouTube link.</p>
          </div>
        ) : null}
      </div>
  )

  return (
    <>
      {anchor ? createPortal(musicButton, anchor) : null}

      {/* YouTube's player. Out of sight unless SHOW_PLAYER is on (src/lib/music/config.ts). */}
      <div
        ref={host}
        aria-hidden={!SHOW_PLAYER}
        className={
          SHOW_PLAYER
            ? `fixed right-3 bottom-3 z-30 h-[200px] w-[356px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-card bg-ink qs-stay-dark ${live ? '' : 'hidden'}`
            : 'pointer-events-none fixed top-0 left-[-10000px] h-[200px] w-[200px]'
        }
      />

      {/* With the panel closed, the song stays in view in a small card beside the question. */}
      {/* The practice screen at its normal size: the card sits in its place beside the question, and stays there. */}
      {anchor && slot && !open && live
        ? createPortal(
            <div>
              <MiniCard
                font={reddit.className}
                accentStyle={accentStyle}
                layout={slotLayout}
                now={now}
                state={state}
                progress={progress}
                canNext={canNext}
                liked={isLiked(now?.videoId)}
                onLike={toggleLike}
                onPrev={prevSong}
                onToggle={toggle}
                onNext={nextSong}
                onOpen={show}
              />
            </div>,
            slot,
          )
        : null}
      {/* No room beside the question (a zoomed-in page, a narrow window, a phone): the card moves over the question
          numbers at the right, and can be dragged from there. Away from the practice screen it floats in the corner. Either way
          it stays where it is dragged to, and a double-click sends it back. */}
      {live && !open && (!anchor || !slot)
        ? createPortal(
            <div
              ref={floatEl}
              onPointerDown={onFloatDown}
              onClickCapture={swallowDragClick}
              onDoubleClick={() => {
                setFloatAt(null)
                try {
                  localStorage.removeItem(FLOAT_KEY)
                } catch {
                  // Blocked storage.
                }
              }}
              title="Drag to move; double-click to put it back"
              className="fixed z-40 w-[min(232px,calc(100vw-1.5rem))] cursor-grab touch-none select-none active:cursor-grabbing"
              style={
                floatAt
                  ? { left: floatAt.x, top: floatAt.y }
                  : anchor
                    ? { right: 12, top: 76 }
                    : { right: 12, bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }
              }
            >
              <MiniCard
                font={reddit.className}
                accentStyle={accentStyle}
                layout="row"
                now={now}
                state={state}
                progress={progress}
                canNext={canNext}
                liked={isLiked(now?.videoId)}
                onLike={toggleLike}
                onPrev={prevSong}
                onToggle={toggle}
                onNext={nextSong}
                onOpen={anchor ? show : () => stop()}
                floating={!anchor}
              />
            </div>,
            document.body,
          )
        : null}

      {open ? (
        <button
          type="button"
          aria-label="Close the music"
          onClick={() => setOpen(false)}
          className="fixed inset-x-0 top-14 bottom-0 z-30 bg-ink/10 sm:top-16 lg:hidden"
        />
      ) : null}
      <aside
        id={panelId}
        aria-label="Study music"
        inert={!open}
        style={accentStyle}
        className={`qm ${reddit.className} ${playing ? '' : 'qm-still'} fixed top-14 right-0 bottom-0 z-40 w-full overflow-y-auto overscroll-contain border-l border-rule bg-surface transition-transform duration-200 ease-out sm:top-16 sm:w-[24rem] ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {hello && open ? <MusicHello onDone={() => setHello(false)} /> : null}
        <section className="qm-player">
          <div className="qm-amb" aria-hidden="true">
            {now?.videoId ? (
              <>
                <span className="qm-a1" style={{ backgroundImage: `url(${cover(now.videoId)})` }} />
                <span className="qm-a2" style={{ backgroundImage: `url(${cover(now.videoId)})` }} />
              </>
            ) : null}
          </div>
          {toast ? (
            <div key={toast.key} className="qm-toast" role="status">
              {toast.text}
            </div>
          ) : null}

          <div className="mb-3 flex justify-end">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close this panel (the music keeps playing)"
              title="Close (the music keeps playing)"
              className="qm-glass qm-press"
            >
              <CloseIcon size={14} />
            </button>
          </div>

          <div
            className="qm-stack"
            onPointerDown={live ? onArtDown : undefined}
            onPointerMove={live ? onArtMove : undefined}
            onPointerUp={live ? onArtUp : undefined}
            onPointerCancel={live ? onArtUp : undefined}
          >
            {nextUp ? (
              <div className="qm-card qm-card-back" aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail; nothing to optimise */}
                <img src={cover(nextUp)} alt="" />
              </div>
            ) : null}
            <div
              className={`qm-card qm-card-front ${drag !== null ? 'qm-drag' : ''}`}
              style={drag ? { transform: `translateX(${drag}px) rotate(${drag / 20}deg)` } : undefined}
            >
              {now?.videoId ? (
                // eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail; nothing to optimise
                <img key={now.videoId} src={cover(now.videoId)} alt="" draggable={false} />
              ) : (
                <span className="qm-blank">
                  <MusicNotes size={56} aria-hidden="true" />
                </span>
              )}
            </div>
          </div>

          <div className="mt-6 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="qm-title">
                {state === 'loading' && !now?.title ? 'Starting…' : now?.title ? cleanTitle(now.title) : 'Pick a song'}
              </p>
              <p className="qm-artist">{state === 'tap' ? 'Press play to start' : (now?.author ?? 'Search below, or paste a link')}</p>
            </div>
            {now?.videoId ? (
              <button
                type="button"
                onClick={toggleLike}
                aria-label={isLiked(now.videoId) ? 'Remove from Liked' : 'Like'}
                aria-pressed={isLiked(now.videoId)}
                className={`qm-glass qm-press ${isLiked(now.videoId) ? 'qm-on' : ''}`}
              >
                <HeartIcon size={16} filled={isLiked(now.videoId)} />
                {burst ? (
                  <span key={burst} className="qm-burst" aria-hidden="true">
                    {Array.from({ length: 8 }, (_, k) => (
                      <i key={k} style={{ ['--r' as string]: `${k * 45}deg` }} />
                    ))}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>

          <div className="qm-wave">
            {wave.map((height, k) => (
              <i key={k} className={k / WAVE_BARS < progress ? 'qm-done' : ''} style={{ height: `${height * 100}%` }} />
            ))}
            <input
              type="range"
              aria-label="Song position"
              aria-valuetext={`${clockText(at)} of ${clockText(clock.total)}`}
              min={0}
              max={Math.max(1, Math.floor(clock.total))}
              step={1}
              disabled={clock.total <= 0}
              value={Math.min(at, Math.max(1, clock.total))}
              onChange={(event) => setScrub(Number(event.target.value))}
              onPointerUp={() => (scrub !== null ? seekTo(scrub) : undefined)}
              onKeyUp={() => (scrub !== null ? seekTo(scrub) : undefined)}
              onBlur={() => setScrub(null)}
            />
          </div>
          <div className="qm-times">
            <span>{clockText(at)}</span>
            <span>-{clockText(Math.max(0, clock.total - at))}</span>
          </div>

          <div className="qm-ctrl">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Shuffle"
              aria-pressed={prefs.shuffle}
              className={`qm-sm qm-press ${prefs.shuffle ? 'qm-on' : ''}`}
            >
              <ShuffleIcon size={20} />
            </button>
            <button type="button" onClick={prevSong} disabled={!live || state === 'loading'} aria-label="Previous song" className="qm-big">
              <PrevIcon size={34} />
            </button>
            <button
              type="button"
              onClick={toggle}
              disabled={!(state === 'playing' || state === 'paused' || state === 'tap')}
              aria-label={playing ? 'Pause' : 'Play'}
              className="qm-big qm-play"
            >
              {playing ? <PauseIcon size={42} /> : <PlayIcon size={42} />}
            </button>
            <button type="button" onClick={nextSong} disabled={!canNext} aria-label="Next song" className="qm-big">
              <NextIcon size={34} />
            </button>
            <button
              type="button"
              onClick={cycleRepeat}
              aria-label={['Repeat is off', 'Repeat all', 'Repeat this song'][prefs.repeat]}
              className={`qm-sm qm-press ${prefs.repeat ? 'qm-on' : ''}`}
            >
              <RepeatIcon size={20} />
              {prefs.repeat === 2 ? <span className="qm-one">1</span> : null}
            </button>
          </div>

          <div className="qm-vol">
            <SpeakerIcon size={14} />
            <input
              type="range"
              aria-label="Volume"
              min={0}
              max={100}
              step={1}
              value={prefs.volume}
              onChange={(event) => louder(Number(event.target.value))}
              className="qm-range"
              style={{ ['--v' as string]: `${prefs.volume}%` }}
            />
            <SpeakerIcon size={18} loud />
          </div>

          <div className="qm-foot">
            <button
              type="button"
              onClick={() => setTimerMenu((value) => !value)}
              aria-label="Focus timer"
              aria-expanded={timerMenu}
              className={timer ? 'qm-on' : ''}
            >
              <span className="qm-ring">
                <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
                  <circle cx="11" cy="11" r="9.5" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="2" />
                  <circle
                    cx="11"
                    cy="11"
                    r="9.5"
                    fill="none"
                    stroke="#fff"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray="59.7"
                    strokeDashoffset={timer && timer !== 'song' ? 59.7 * (1 - timerLeft / timer.total) : 59.7}
                    transform="rotate(-90 11 11)"
                  />
                </svg>
                <MoonIcon size={14} />
              </span>
              {timer === 'song' ? 'End of song' : timer ? clockText(timerLeft) : null}
            </button>
            {focus > 0 ? (
              <span className="qm-focus" title="How long the music has played">
                <b />
                Focus {clockText(focus)}
              </span>
            ) : null}
            <button type="button" onClick={() => setTab(tab === 'next' ? 'search' : 'next')} aria-label="Up next" className={tab === 'next' ? 'qm-on' : ''}>
              <QueueIcon size={20} />
            </button>
            {timerMenu ? (
              <div className="qm-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => setFocusTimer(25)}>
                  Pomodoro <span>25 min</span>
                </button>
                <button type="button" role="menuitem" onClick={() => setFocusTimer(15)}>
                  15 min
                </button>
                <button type="button" role="menuitem" onClick={() => setFocusTimer(45)}>
                  45 min
                </button>
                <button type="button" role="menuitem" onClick={() => setFocusTimer(60)}>
                  1 hour
                </button>
                <button type="button" role="menuitem" onClick={() => setFocusTimer('song')}>
                  End of song
                </button>
                {timer ? (
                  <button type="button" role="menuitem" onClick={() => setFocusTimer('off')} style={{ color: '#ff3b30' }}>
                    Turn off
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {live ? (
            <div className="mt-2 flex justify-center">
              <button type="button" onClick={() => stop()} className="qm-press text-[12px] font-semibold text-white/55 hover:text-white">
                Stop music
              </button>
            </div>
          ) : null}
        </section>

        <section className="qm-lib">
          <div className="qm-tabs" role="tablist">
            <span
              className="qm-pill"
              aria-hidden="true"
              style={{ left: `calc(14px + (100% - 28px) * ${(2 * Math.max(0, tabIndex) + 1) / 8} - 9px)`, opacity: tabIndex >= 0 ? 1 : 0 }}
            />
            {TABS.map((name) => (
              <button key={name} type="button" role="tab" aria-selected={tab === name} className={tab === name ? 'qm-on' : ''} onClick={() => setTab(name)}>
                {name === 'search' ? <SearchIcon size={19} /> : name === 'liked' ? <HeartIcon size={19} filled /> : name === 'recent' ? <ClockIcon size={19} /> : <LinkIcon size={19} />}
                {name === 'search' ? 'Search' : name === 'liked' ? 'Liked' : name === 'recent' ? 'Recent' : 'Link'}
                {name === 'liked' && liked.length ? <span className="qm-count">{liked.length}</span> : null}
              </button>
            ))}
          </div>
          <div key={tab} className="qm-view">
            {library()}
          </div>
          {problem ? (
            <p role="alert" className="mt-3 text-[13px] text-incorrect">
              {problem}
            </p>
          ) : null}
        </section>
      </aside>
    </>
  )
}

/**
 * The small card beside the question while the panel is closed: the song's colours, its artwork, title and artist, a thin
 * progress line, and Like, Previous, Play, Next and Open. In a narrow strip the artwork goes on top and only the three
 * middle buttons stay. Pressing the song opens the panel.
 */
function MiniCard({
  font,
  accentStyle,
  layout,
  now,
  state,
  progress,
  canNext,
  liked,
  onLike,
  onPrev,
  onToggle,
  onNext,
  onOpen,
  floating = false,
}: {
  font: string
  accentStyle: React.CSSProperties
  layout: 'strip' | 'row'
  now: NowPlaying | null
  state: PlayerState
  progress: number
  canNext: boolean
  liked: boolean
  onLike: () => void
  onPrev: () => void
  onToggle: () => void
  onNext: () => void
  onOpen: () => void
  /** On a page with no practice screen, the card's last button stops the music instead of opening the panel. */
  floating?: boolean
}) {
  const playing = state === 'playing'
  return (
    <div className={`qm-mini-wrap ${font} ${playing ? '' : 'qm-still'}`} style={accentStyle}>
      <div role="group" aria-label="Now playing" className="qm-mini" style={layout === 'row' ? { maxWidth: 'none' } : undefined}>
        <span className="qm-mini-bg" aria-hidden="true" style={now?.videoId ? { backgroundImage: `url(${cover(now.videoId)})` } : undefined} />
        <button type="button" onClick={floating ? undefined : onOpen} className="qm-mini-top" aria-label={floating ? 'Now playing' : 'Open the music panel'}>
          <span className="qm-mini-art">
            {now?.videoId ? (
              // eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail; nothing to optimise
              <img key={now.videoId} src={cover(now.videoId)} alt="" />
            ) : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="qm-mini-t block">{now?.title ? cleanTitle(now.title) : 'Starting…'}</span>
            <span className="qm-mini-a block">{now?.author ?? ''}</span>
          </span>
          <span className={`qm-eq ${playing ? '' : 'qm-hold'}`} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </button>
        <div className="qm-mini-prog" aria-hidden="true">
          <i style={{ width: `${progress * 100}%` }} />
        </div>
        <div className="qm-mini-ctl">
          <button type="button" onClick={onLike} aria-label={liked ? 'Remove from Liked' : 'Like'} aria-pressed={liked} className={`qm-mini-extra ${liked ? 'qm-on' : ''}`}>
            <HeartIcon size={18} filled={liked} />
          </button>
          <button type="button" onClick={onPrev} disabled={state === 'loading'} aria-label="Previous song">
            <PrevIcon size={24} />
          </button>
          <button type="button" onClick={onToggle} disabled={state === 'loading'} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <PauseIcon size={28} /> : <PlayIcon size={28} />}
          </button>
          <button type="button" onClick={onNext} disabled={!canNext} aria-label="Next song">
            <NextIcon size={24} />
          </button>
          <button type="button" onClick={onOpen} aria-label={floating ? 'Stop the music' : 'Open the music panel'} title={floating ? 'Stop' : 'Open'} className="qm-mini-extra">
            {floating ? <CloseIcon size={16} /> : <UpIcon size={18} />}
          </button>
        </div>
      </div>
    </div>
  )
}

// The player's own icons: filled transport shapes and thin line glyphs, drawn for this panel.
type IconProps = { size: number }
function PlayIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 4.8c0-.8.9-1.3 1.5-.8l11 7.2c.6.4.6 1.2 0 1.6l-11 7.2c-.6.5-1.5 0-1.5-.8V4.8Z" />
    </svg>
  )
}
function PauseIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="5.5" y="4" width="4.6" height="16" rx="1.3" />
      <rect x="13.9" y="4" width="4.6" height="16" rx="1.3" />
    </svg>
  )
}
function PrevIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M11.2 12 19.6 6.2c.6-.4 1.4 0 1.4.8v10c0 .8-.8 1.2-1.4.8L11.2 12Zm-8.2 0 8.4-5.8c.6-.4 1.4 0 1.4.8v10c0 .8-.8 1.2-1.4.8L3 12Z" />
    </svg>
  )
}
function NextIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.8 12 4.4 17.8c-.6.4-1.4 0-1.4-.8V7c0-.8.8-1.2 1.4-.8L12.8 12Zm8.2 0-8.4 5.8c-.6.4-1.4 0-1.4-.8V7c0-.8.8-1.2 1.4-.8L21 12Z" />
    </svg>
  )
}
function HeartIcon({ size, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.6 4.5 7.1 4.5c2 0 3.6 1.1 4.9 2.8 1.3-1.7 2.9-2.8 4.9-2.8 3.5 0 5.7 3.5 4.4 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  )
}
function ShuffleIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7h3.5c2 0 3.2 1 4.2 2.6l2.6 4.8c.9 1.6 2.2 2.6 4.2 2.6H21M3 17h3.5c1.4 0 2.4-.5 3.2-1.3M14.3 8.3C15.1 7.5 16.1 7 17.5 7H21M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5" />
    </svg>
  )
}
function RepeatIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H20M17 3l3 3-3 3M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H4M7 21l-3-3 3-3" />
    </svg>
  )
}
function SpeakerIcon({ size, loud = false }: IconProps & { loud?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M3 9h3l5-4v14l-5-4H3z" fill="currentColor" stroke="none" />
      {loud ? <path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12" /> : null}
    </svg>
  )
}
function MoonIcon({ size }: IconProps) {
  return (
    <svg className="qm-moon" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ position: 'absolute', inset: 4 }}>
      <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
    </svg>
  )
}
function QueueIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 6h11M4 12h11M4 18h7M18 14v7M14.5 17.5 18 21l3.5-3.5" />
    </svg>
  )
}
function SearchIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m20 20-4.5-4.5" />
    </svg>
  )
}
function ClockIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  )
}
function LinkIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2" />
      <path d="M14 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" />
    </svg>
  )
}
function ClipIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="7" y="4" width="10" height="4" rx="1.5" />
      <path d="M8 6H6.5A1.5 1.5 0 0 0 5 7.5v12A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-12A1.5 1.5 0 0 0 17.5 6H16" />
    </svg>
  )
}
function UpIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 14l5-5 5 5" />
    </svg>
  )
}
function CloseIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  )
}
