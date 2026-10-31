'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MusicNotes, Pause, Play, SkipBack, SkipForward, Stop, X } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'
import { SETTLED_MS, SHOW_PLAYER } from '@/lib/music/config'
import { HIDDEN_GAP_MS, Listening, REPORT_EVERY_MS, type PlayEnding, type PlaySource } from '@/lib/music/listening'
import { STATIONS } from '@/lib/music/stations'
import { bandEdges, bandLevels, barHeight, nextPeak } from '@/lib/music/spectrum'
import type { Hit } from '@/lib/music/search'
import { parseMusicLink, type MusicSource } from '@/lib/music/youtube'

/**
 * Optional study music for the practice screens: a button in the header opens a small panel.
 *
 *  - Off until pressed. Nothing from YouTube loads, and nothing plays, until the student picks a station or pastes a
 *    link, so a page costs nothing for someone who does not want music.
 *  - The sound is YouTube's: its own embedded player, controlled through YouTube's IFrame Player API, so the songs,
 *    their licences and any ads stay YouTube's. The panel always says what is playing and links to it on YouTube.
 *  - Where the player sits is set in src/lib/music/config.ts (SHOW_PLAYER): out of sight, or shown in the corner.
 *  - Closing the panel keeps the music going. Stop, or leaving the screen, ends it.
 *  - The last choice and the volume are remembered on this device. Whether it is playing is not.
 *  - What a signed-in student plays, for how long and how it ends, and what they search for, is recorded for the site's
 *    admins (src/lib/music/listening.ts, /admin/music).
 */

const KEY = 'qs-focus-music'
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
const QUICK = [
  'Karan Aujla',
  'Diljit Dosanjh',
  'AP Dhillon',
  'Honey Singh',
  'Talwiinder',
  'Arijit Singh',
  'Neha Kakkar',
  'Jubin Nautiyal',
  'Punjabi',
  'Lo-fi',
]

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
  /** A station id, or CUSTOM. */
  choice: string
  /** The last link pasted. */
  link: string
  /** 0 to 100. */
  volume: number
}

const DEFAULTS: Prefs = { choice: STATIONS[0].id, link: '', volume: 40 }

function readPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null
    if (!saved) return DEFAULTS
    const known = saved.choice === CUSTOM || STATIONS.some((station) => station.id === saved.choice)
    const volume = typeof saved.volume === 'number' && saved.volume >= 0 && saved.volume <= 100 ? saved.volume : DEFAULTS.volume
    return {
      choice: known && saved.choice ? saved.choice : DEFAULTS.choice,
      link: typeof saved.link === 'string' ? saved.link.slice(0, 300) : '',
      volume,
    }
  } catch {
    return DEFAULTS
  }
}

function writePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    // Private windows and blocked storage: the choice just is not remembered.
  }
}

interface NowPlaying {
  title: string
  author: string
  videoId: string
}

function clockText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

const HINT_KEY = 'qs-music-hint'

/** `hint`: show the one-time note under the button (the practice screen, not a timed exam). */
/**
 * `slot`: where the small now-playing card goes while the panel is closed (an element of the screen): the free strip beside
 * the question, or the left section of an OPPE paper; `slotLayout` is how it is set out there.
 */
/**
 * `otherOpen` and `onOpen`: another panel that takes the same place on the screen (the discussion). Only one is open at a
 * time: when the other opens, this panel closes (the music plays on); when this one opens, `onOpen` closes the other.
 */
export function FocusMusic({
  hint = false,
  slot = null,
  slotLayout = 'strip',
  otherOpen = false,
  onOpen,
}: {
  hint?: boolean
  slot?: HTMLElement | null
  slotLayout?: 'strip' | 'row'
  otherOpen?: boolean
  onOpen?: () => void
}) {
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
  function show() {
    setOpen(true)
    onOpen?.()
  }
  // Read on the client only. Nothing drawn while the panel is closed depends on it, so the server's markup and
  // the first client render still agree.
  const [prefs, setPrefs] = useState<Prefs>(() => (typeof window === 'undefined' ? DEFAULTS : readPrefs()))
  const [draft, setDraft] = useState(() => (typeof window === 'undefined' ? '' : readPrefs().link))
  const [choice, setChoice] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'paused' | 'tap' | 'blocked' | 'failed'>('idle')
  const [now, setNow] = useState<NowPlaying | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [isList, setIsList] = useState(false)
  const queue = useRef<string[]>([])
  // How many times the music has been stopped (a new pick stops the last one first).
  const stops = useRef(0)
  // The songs already played from the queue (for Previous), and the one playing now.
  const past = useRef<string[]>([])
  const nowId = useRef<string | null>(null)
  // The record of what is played (src/lib/music/listening.ts), and how the songs of the current pick were chosen: the
  // first is the one picked, the rest of a search's results play on after it.
  const listening = useRef<Listening | null>(null)
  const origin = useRef<{ source: PlaySource; station: string | null; query: string | null; first: boolean }>({
    source: 'station',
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
  // While the thumb is being dragged the bar follows the finger, not the song.
  const [scrub, setScrub] = useState<number | null>(null)

  useEffect(() => {
    volume.current = prefs.volume
  }, [prefs.volume])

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
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onLeave)
    return () => {
      window.clearInterval(every)
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onLeave)
    }
  }, [])

  // Leaving the screen ends the music.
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
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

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

  function remember(next: Partial<Prefs>) {
    const merged = { ...prefs, ...next }
    setPrefs(merged)
    writePrefs(merged)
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
    setChoice(null)
    setNow(null)
    setState('idle')
    setClock({ at: 0, total: 0 })
    setScrub(null)
    setIsList(false)
    queue.current = []
    past.current = []
    nowId.current = null
    setQueueLeft(0)
  }

  async function begin(id: string, source: MusicSource, following: string[] = [], first?: Hit) {
    stop('skipped')
    const station = STATIONS.some((entry) => entry.id === id) ? id : null
    const searchedFor = query.trim()
    origin.current = station
      ? { source: 'station', station, query: null, first: true }
      : id === CUSTOM
        ? { source: 'link', station: null, query: null, first: true }
        : { source: searchedFor ? 'search' : 'popular', station: null, query: searchedFor || null, first: true }
    queue.current = following
    setQueueLeft(following.length)
    if (first) {
      setNow({ title: first.title, author: first.channel, videoId: first.id })
      nowId.current = first.id
    }
    setProblem(null)
    setChoice(id)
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
              title: data.title ?? '',
              author: data.author ?? '',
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
              from.first = false
            } else heard.resume()
          } else if (event.data !== PLAYING) heard.hold()
          if (data?.video_id && data.title) heard.name(data.video_id, data.title, data.author ?? '')
          if (event.data === ENDED) heard.close('finished')
          if (event.data === PLAYING) {
            window.clearTimeout(startTimer.current)
            setState('playing')
          } else if (event.data === PAUSED) {
            setState('paused')
          } else if (event.data === ENDED && queue.current.length > 0) {
            // The song finished: the next one from the results it was picked from.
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
            // Its owner does not let other sites play it: on a playlist, move on to the next song.
            if (source.kind === 'playlist') {
              event.target.nextVideo()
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

  function playStation(id: string) {
    const station = STATIONS.find((entry) => entry.id === id)
    if (!station) return
    remember({ choice: id })
    if (station.source.kind !== 'mix') {
      void begin(id, station.source)
      return
    }
    // A mix: our server picks its songs from the catalogue, in a new order each time; they play one after another. If
    // something else is picked (or Stop pressed) before they arrive, they are not played.
    stop('skipped')
    const ticket = stops.current
    setChoice(id)
    setProblem(null)
    setState('loading')
    fetch(`/api/music/search?mix=${station.source.mix}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((body: { results: Hit[] }) => {
        if (ticket !== stops.current) return
        const [first, ...rest] = body.results
        if (!first) throw new Error('empty')
        void begin(
          id,
          { kind: 'video', id: first.id },
          rest.map((entry) => entry.id),
          first,
        )
      })
      .catch(() => {
        if (ticket !== stops.current) return
        setState('failed')
        setProblem('That station could not be loaded. Check your connection and try again.')
      })
  }

  function playHit(list: Hit[], at: number) {
    const picked = list[at]
    if (!picked) return
    void begin(
      `song:${picked.id}`,
      { kind: 'video', id: picked.id },
      list.slice(at + 1).map((entry) => entry.id),
      picked,
    )
  }

  function nextSong() {
    if (isList) {
      listening.current?.close('skipped')
      player.current?.nextVideo()
      return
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

  function playLink() {
    const source = parseMusicLink(draft)
    if (!source) {
      setProblem('That is not a YouTube video or playlist link. Copy the address from the YouTube page and paste it here.')
      return
    }
    remember({ choice: CUSTOM, link: draft.trim() })
    void begin(CUSTOM, source)
  }

  function louder(next: number) {
    remember({ volume: next })
    player.current?.setVolume(next)
  }

  const live = state === 'playing' || state === 'paused' || state === 'loading' || state === 'tap'
  const canNext = isList || queueLeft > 0

  return (
    <>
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
            <span
              aria-hidden="true"
              style={{ left: hinting.caret }}
              className="absolute -top-1 h-2.5 w-2.5 rotate-45 rounded-[2px] bg-ink"
            />
            <p className="text-ui text-surface">Ad-free music while you study</p>
            <p className="mt-0.5 text-meta text-surface/65">
              Search any song, or play a Bollywood, Punjabi or lo-fi station.
            </p>
          </div>
        ) : null}
      </div>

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

      {/* With the panel closed, the song stays in view beside Instructions in the question header. */}
      {slot && !open && live
        ? createPortal(
            <MiniPlayer
              layout={slotLayout}
              now={now}
              state={state}
              canNext={canNext}
              onPrev={prevSong}
              onToggle={() => (state === 'playing' ? player.current?.pauseVideo() : player.current?.playVideo())}
              onNext={nextSong}
              onOpen={show}
            />,
            slot,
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
        className={`fixed top-14 right-0 bottom-0 z-40 w-full overflow-y-auto sm:top-16 border-l border-rule bg-surface p-4 qs-music transition-transform duration-200 ease-out sm:w-[26.25rem] lg:w-[21.25rem] ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-ui text-ink">Study music</h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close this panel (the music keeps playing)"
            title="Close (the music keeps playing)"
            className="flex h-8 w-8 items-center justify-center rounded-control text-ink-muted hover:bg-surface-2 hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {
          <div className="qs-stay-dark mt-2 overflow-hidden rounded-card bg-ink px-4 pt-5 pb-4 text-surface">
            <div className="flex justify-center">
              <div className="relative h-36 w-36">
                {/* The record: grooves, a sheen that turns with it, the song's picture as its label. It turns while the song plays and rests when it is paused. */}
                <div
                  aria-hidden="true"
                  className="qs-disc absolute inset-0 rounded-full"
                  style={{
                    animationPlayState: state === 'playing' ? 'running' : 'paused',
                  }}
                >
                  <span className="qs-disc-label absolute top-1/2 left-1/2 h-[2.6rem] w-[2.6rem] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full">
                    {now?.videoId ? (
                      // eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail; nothing to optimise
                      <img src={`https://i.ytimg.com/vi/${now.videoId}/mqdefault.jpg`} alt="" className="h-full w-full object-cover" />
                    ) : null}
                  </span>
                  <span className="absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink" />
                </div>
              </div>
            </div>

            <p className="mt-4 text-micro text-surface/55">
              {state === 'loading'
                ? 'Starting…'
                : state === 'paused'
                  ? 'Paused'
                  : state === 'tap'
                    ? 'Press to start'
                    : state === 'playing'
                      ? 'Now playing'
                      : 'Nothing playing'}
            </p>
            {!now?.title && state === 'idle' ? <p className="mt-0.5 text-ui font-medium text-surface">Pick a song below</p> : null}
            {now?.title ? <p className="mt-0.5 line-clamp-2 text-ui font-medium text-surface">{now.title}</p> : null}
            {now?.author ? <p className="truncate text-micro text-surface/60">{now.author}</p> : null}

            {state === 'playing' || state === 'paused' ? (
              <div className="mt-3">
                <input
                  type="range"
                  aria-label="Song position"
                  aria-valuetext={`${clockText(scrub ?? clock.at)} of ${clockText(clock.total)}`}
                  min={0}
                  max={Math.max(1, Math.floor(clock.total))}
                  step={1}
                  disabled={clock.total <= 0}
                  value={Math.min(scrub ?? clock.at, Math.max(1, clock.total))}
                  onChange={(event) => setScrub(Number(event.target.value))}
                  onPointerUp={() => {
                    if (scrub !== null) player.current?.seekTo(scrub, true)
                    setClock((c) => ({ ...c, at: scrub ?? c.at }))
                    setScrub(null)
                  }}
                  onKeyUp={() => {
                    if (scrub !== null) player.current?.seekTo(scrub, true)
                    setClock((c) => ({ ...c, at: scrub ?? c.at }))
                    setScrub(null)
                  }}
                  onBlur={() => setScrub(null)}
                  className="qs-seek w-full"
                  style={{
                    ['--seek' as string]: `${clock.total > 0 ? Math.min(100, ((scrub ?? clock.at) / clock.total) * 100) : 0}%`,
                  }}
                />
                <div className="mt-1 flex justify-between text-micro tabular-nums text-surface/55">
                  <span>{clockText(scrub ?? clock.at)}</span>
                  <span>{clockText(clock.total)}</span>
                </div>
              </div>
            ) : null}

            <div className="mt-3 flex items-center justify-center gap-3">
              {state === 'playing' || state === 'paused' ? (
                <button
                  type="button"
                  onClick={prevSong}
                  aria-label="Previous song"
                  title="Previous song"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-surface/80 hover:bg-surface/10 hover:text-surface"
                >
                  <SkipBack size={20} weight="fill" aria-hidden="true" />
                </button>
              ) : null}
              {state === 'playing' || state === 'paused' || state === 'tap' ? (
                <button
                  type="button"
                  onClick={() => (state === 'playing' ? player.current?.pauseVideo() : player.current?.playVideo())}
                  aria-label={state === 'playing' ? 'Pause' : 'Play'}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-ink transition-transform hover:scale-105"
                >
                  {state === 'playing' ? (
                    <Pause size={20} weight="fill" aria-hidden="true" />
                  ) : (
                    <Play size={20} weight="fill" aria-hidden="true" />
                  )}
                </button>
              ) : null}
              {canNext && (state === 'playing' || state === 'paused') ? (
                <button
                  type="button"
                  onClick={nextSong}
                  aria-label="Next song"
                  title="Next song"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-surface/80 hover:bg-surface/10 hover:text-surface"
                >
                  <SkipForward size={20} weight="fill" aria-hidden="true" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => stop()}
                aria-label="Stop"
                title="Stop"
                className="flex h-9 w-9 items-center justify-center rounded-full text-surface/80 hover:bg-surface/10 hover:text-surface"
              >
                <Stop size={16} weight="fill" aria-hidden="true" />
              </button>
            </div>
          </div>
        }

        <div className="mt-3">
          <label htmlFor={`${panelId}-volume`} className="flex items-center justify-between text-micro text-ink-faint">
            <span>Volume</span>
            <span className="tabular-nums">{prefs.volume}%</span>
          </label>
          <input
            id={`${panelId}-volume`}
            type="range"
            min={0}
            max={100}
            step={1}
            value={prefs.volume}
            onChange={(event) => louder(Number(event.target.value))}
            className="mt-1 w-full accent-[var(--color-ink)]"
          />
        </div>

        <div className="mt-3">
          <label htmlFor={`${panelId}-search`} className="text-micro text-ink-faint">
            Search a song or an artist
          </label>
          <input
            id={`${panelId}-search`}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder="Try: karan aujla"
            className="mt-1 h-9 w-full rounded-control border border-rule bg-surface px-3 text-meta text-ink placeholder:text-ink-faint"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setQuery(name)}
                className="rounded-full border border-rule px-2.5 py-1 text-micro text-ink-muted hover:border-rule-strong hover:text-ink"
              >
                {name}
              </button>
            ))}
          </div>
          <p className="mt-3 text-micro text-ink-faint">{searched ? `${hits.length} found` : 'Popular this year'}</p>
          {searched && hits.length === 0 ? (
            <p className="mt-1 text-meta text-ink-muted">
              Nothing found for that yet. Try the artist&apos;s name, or paste a YouTube link below.
            </p>
          ) : (
            <ul className="mt-1 flex flex-col">
              {hits.map((hit, at) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => playHit(hits, at)}
                    className={`flex w-full items-center gap-3 rounded-control px-2 py-1.5 text-left transition-colors hover:bg-surface-2 ${now?.videoId === hit.id ? 'bg-surface-2' : ''}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail; nothing to optimise */}
                    <img
                      src={`https://i.ytimg.com/vi/${hit.id}/default.jpg`}
                      alt=""
                      width={48}
                      height={36}
                      loading="lazy"
                      className="h-9 w-12 shrink-0 rounded-[3px] bg-surface-2 object-cover"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-ui text-ink">{hit.title}</span>
                      <span className="block truncate text-micro text-ink-muted">
                        {hit.channel} · {Math.floor(hit.seconds / 60)}:{String(hit.seconds % 60).padStart(2, '0')}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="mt-3 text-micro text-ink-faint">Stations</p>
        <ul className="mt-1 flex flex-col">
          {STATIONS.map((station) => {
            const on = choice === station.id && live
            return (
              <li key={station.id}>
                <button
                  type="button"
                  onClick={() => playStation(station.id)}
                  aria-pressed={on}
                  className={`flex w-full flex-col rounded-control px-2.5 py-1.5 text-left transition-colors hover:bg-surface-2 ${on ? 'bg-surface-2' : ''}`}
                >
                  <span className="text-ui text-ink">{station.name}</span>
                  <span className="text-micro text-ink-muted">{station.note}</span>
                </button>
              </li>
            )
          })}
        </ul>

        <form
          className="mt-3 border-t border-rule pt-3"
          onSubmit={(event) => {
            event.preventDefault()
            playLink()
          }}
        >
          <label htmlFor={`${panelId}-link`} className="text-micro text-ink-faint">
            Or your own song: paste its YouTube link
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id={`${panelId}-link`}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://www.youtube.com/…"
              className="h-9 min-w-0 flex-1 rounded-control border border-rule bg-surface px-3 text-meta text-ink placeholder:text-ink-faint"
            />
            <button type="submit" className={buttonClass('outline', 'sm')}>
              Play
            </button>
          </div>
        </form>

        {problem ? (
          <p role="alert" className="mt-2 text-micro text-incorrect">
            {problem}
          </p>
        ) : null}
      </aside>
    </>
  )
}

/**
 * The wave: a few soft rounded bars that jump on the beat. YouTube's player gives no audio data, so this is not the sound's own
 * analysis: each song gets a steady tempo of its own (from its id), the middle bars kick on the beat, the ones around them
 * answer on the off-beat, and the outer ones run at double time. A paused song freezes the bars and fades them.
 */
const BARS = 11
const BARS_WIDE = 21

function tempoOf(seed: string): number {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return 78 + (hash % 51) // beats per minute, 78 to 128
}

function Wave({ playing, seed, wide = false, analyser = null }: { playing: boolean; seed: string; wide?: boolean; analyser?: AnalyserNode | null }) {
  const bars = wide ? BARS_WIDE : BARS
  const beat = 60 / tempoOf(seed || 'quiz')
  const els = useRef<(HTMLSpanElement | null)[]>([])
  const live = analyser !== null

  // With the sound shared, each bar is one band of the song's real spectrum, low sounds on the left and high on the right,
  // scaled against the loudest recent moment so a quiet part is low and a loud one is high.
  useEffect(() => {
    const nodes = els.current
    if (!analyser) {
      nodes.forEach((node) => {
        if (node) node.style.transform = ''
      })
      return
    }
    if (!playing) return
    const data = new Uint8Array(analyser.frequencyBinCount)
    const edges = bandEdges(analyser.context.sampleRate, analyser.fftSize, bars)
    let peak = 60
    let frame = 0
    const tick = () => {
      analyser.getByteFrequencyData(data)
      const levels = bandLevels(data, edges)
      peak = nextPeak(peak, Math.max(...levels))
      levels.forEach((level, i) => {
        const node = nodes[i]
        if (node) node.style.transform = `scaleY(${barHeight(level, peak)})`
      })
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [analyser, playing, bars])

  return (
    <span aria-hidden="true" className={`flex h-7 w-full items-center justify-between px-0.5 ${live ? 'qs-wave-live' : ''}`}>
      {Array.from({ length: bars }, (_, i) => {
        const far = Math.abs(i - (bars - 1) / 2) / ((bars - 1) / 2) // 0 in the middle, 1 at the ends
        const role = far < 0.34 ? 'kick' : far < 0.7 ? 'snare' : 'hat'
        const swell = Math.cos(far * (Math.PI / 2)) // the middle is tallest
        return (
          <span
            key={i}
            ref={(node) => {
              els.current[i] = node
            }}
            className="qs-wave-bar h-full w-[3px] rounded-full bg-ink"
            style={{
              animationDuration: `${role === 'hat' ? beat / 2 : beat}s`,
              animationDelay: `${role === 'snare' ? -beat / 2 : 0}s`,
              animationPlayState: playing ? 'running' : 'paused',
              opacity: playing ? (live ? 0.9 : 0.55 + 0.45 * swell) : 0.28,
              ['--peak' as string]: (role === 'hat' ? 0.5 : 0.6) + 0.4 * swell,
            }}
          />
        )
      })}
    </span>
  )
}

/**
 * The song's cover in a square frame (it changes with every song), the wave, and Previous, Pause and Next. No box and no words
 * around it: it sits straight on the page. Pressing the cover opens the music panel.
 *
 * `strip` (beside the question): the cover, with the wave and then the buttons under it.
 * `row` (the left section of an OPPE paper): the cover, and beside it, as tall as it is, the wave with the buttons under it.
 */
function MiniPlayer({
  now,
  state,
  canNext,
  onPrev,
  onToggle,
  onNext,
  onOpen,
  layout,
}: {
  now: NowPlaying | null
  state: 'idle' | 'loading' | 'playing' | 'paused' | 'tap' | 'blocked' | 'failed'
  canNext: boolean
  onPrev: () => void
  onToggle: () => void
  onNext: () => void
  onOpen: () => void
  layout: 'strip' | 'row'
}) {
  const playing = state === 'playing'
  const cover = now?.videoId ? `https://i.ytimg.com/vi/${now.videoId}/mqdefault.jpg` : null
  const row = layout === 'row'
  // The wave keeps the song's own beat. It is only a picture: nothing to press, and nothing is asked of the browser.
  const wave = (
    <span className="block w-full">
      <Wave playing={playing} seed={now?.videoId ?? ''} wide={row} />
    </span>
  )

  const frame = (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Open the music panel"
      className={`block shrink-0 rounded-[14px] transition-transform hover:scale-[1.02] ${row ? 'h-[3.25rem] w-[3.25rem]' : 'w-full max-w-[7.5rem]'}`}
    >
      <span className="block aspect-square w-full overflow-hidden rounded-[14px] bg-surface-2">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail; nothing to optimise
          <img key={now?.videoId} src={cover} alt="" className="qs-cover-in h-full w-full object-cover" />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-ink-faint">
            <MusicNotes size={row ? 20 : 32} aria-hidden="true" />
          </span>
        )}
      </span>
    </button>
  )

  const buttons = (
    <div className={`flex items-center ${row ? 'w-full justify-between' : 'mt-1 w-full max-w-[7.5rem] justify-center gap-0.5'}`}>
      <button
        type="button"
        onClick={onPrev}
        disabled={state === 'loading'}
        aria-label="Previous song"
        title="Previous song"
        className={`flex items-center justify-center rounded-full text-ink transition-transform hover:scale-110 active:scale-95 disabled:opacity-40 ${row ? 'h-6 w-6' : 'h-8 w-8'}`}
      >
        <SkipBack size={row ? 15 : 20} weight="fill" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onToggle}
        disabled={state === 'loading'}
        aria-label={playing ? 'Pause' : 'Play'}
        title={playing ? 'Pause' : 'Play'}
        className={`flex items-center justify-center rounded-full text-ink transition-transform hover:scale-110 active:scale-95 disabled:opacity-40 ${row ? 'h-7 w-7' : 'h-9 w-9'}`}
      >
        {playing ? <Pause size={row ? 19 : 24} weight="fill" aria-hidden="true" /> : <Play size={row ? 19 : 24} weight="fill" aria-hidden="true" />}
      </button>
      <button
        type="button"
        onClick={onNext}
        disabled={!canNext}
        aria-label="Next song"
        title="Next song"
        className={`flex items-center justify-center rounded-full text-ink transition-transform hover:scale-110 active:scale-95 disabled:opacity-35 disabled:hover:scale-100 ${row ? 'h-6 w-6' : 'h-8 w-8'}`}
      >
        <SkipForward size={row ? 15 : 20} weight="fill" aria-hidden="true" />
      </button>
    </div>
  )

  if (row) {
    return (
      <div role="group" aria-label="Now playing" className="qs-music flex w-full min-w-0 items-stretch gap-3">
        {frame}
        <div className="flex h-[3.25rem] min-w-0 flex-1 flex-col justify-between">
          <div className="flex min-h-0 flex-1 items-center">
            {wave}
          </div>
          {buttons}
        </div>
      </div>
    )
  }
  return (
    <div role="group" aria-label="Now playing" className="qs-music w-[7.5rem]">
      {frame}
      <div className="mt-3 w-full max-w-[7.5rem]">
        {wave}
      </div>
      {buttons}
    </div>
  )
}
