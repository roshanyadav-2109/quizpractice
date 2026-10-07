'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { MusicNotes, Pause, Play, SkipForward, Stop, X } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'
import { SHOW_PLAYER } from '@/lib/music/config'
import { STATIONS } from '@/lib/music/stations'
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
export function FocusMusic({ hint = false }: { hint?: boolean }) {
  const panelId = useId()
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<YTPlayer | null>(null)
  const startTimer = useRef<number | undefined>(undefined)
  const volume = useRef(DEFAULTS.volume)
  const [open, setOpen] = useState(false)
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

  // Leaving the screen ends the music.
  useEffect(
    () => () => {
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

  // The search box: asks our own server, which answers from its catalogue (no YouTube request), a moment after typing stops.
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const timer = window.setTimeout(
      () => {
        fetch(`/api/music/search?q=${encodeURIComponent(query)}`, {
          signal: controller.signal,
        })
          .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
          .then((body: { results: Hit[]; searched: boolean }) => {
            setHits(body.results)
            setSearched(body.searched)
          })
          .catch(() => {
            // Aborted by the next keystroke, or offline: keep what is shown.
          })
      },
      query ? 250 : 0,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, query])

  function remember(next: Partial<Prefs>) {
    const merged = { ...prefs, ...next }
    setPrefs(merged)
    writePrefs(merged)
  }

  function stop() {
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
    setQueueLeft(0)
  }

  async function begin(id: string, source: MusicSource, following: string[] = [], first?: Hit) {
    stop()
    queue.current = following
    setQueueLeft(following.length)
    if (first) setNow({ title: first.title, author: first.channel, videoId: first.id })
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
          if (data?.video_id)
            setNow({
              title: data.title ?? '',
              author: data.author ?? '',
              videoId: data.video_id,
            })
          if (event.data === PLAYING) {
            window.clearTimeout(startTimer.current)
            setState('playing')
          } else if (event.data === PAUSED) {
            setState('paused')
          } else if (event.data === ENDED && queue.current.length > 0) {
            // The song finished: the next one from the results it was picked from.
            const next = queue.current.shift()
            setQueueLeft(queue.current.length)
            if (next) event.target.loadVideoById(next)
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
    void begin(id, station.source)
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
      player.current?.nextVideo()
      return
    }
    const next = queue.current.shift()
    setQueueLeft(queue.current.length)
    if (next) player.current?.loadVideoById(next)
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

  return (
    <>
      <div className="relative shrink-0">
        <button
          ref={button}
          type="button"
          onClick={() => setOpen((value) => !value)}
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
            <p className="text-ui text-surface">Got a song for this?</p>
            <p className="mt-0.5 text-meta text-surface/65">
              Pick your track and let the questions roll. Nothing plays until you say so.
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
            ? `fixed right-3 bottom-3 z-30 h-[200px] w-[356px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-card bg-ink ${live ? '' : 'hidden'}`
            : 'pointer-events-none fixed top-0 left-[-10000px] h-[200px] w-[200px]'
        }
      />

      {open ? (
        <button
          type="button"
          aria-label="Close the music"
          onClick={() => setOpen(false)}
          className="fixed inset-x-0 top-16 bottom-0 z-30 bg-ink/10 lg:hidden"
        />
      ) : null}
      <aside
        id={panelId}
        aria-label="Study music"
        inert={!open}
        className={`fixed top-16 right-0 bottom-0 z-40 w-full overflow-y-auto border-l border-rule bg-surface p-4 qs-music transition-transform duration-200 ease-out sm:w-[26.25rem] lg:w-[21.25rem] ${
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
          <div className="mt-2 overflow-hidden rounded-card bg-ink px-4 pt-5 pb-4 text-surface">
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
              {(isList || queueLeft > 0) && (state === 'playing' || state === 'paused') ? (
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
                onClick={stop}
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

        <p className="mt-3 text-micro text-ink-faint">Lo-fi radio stations</p>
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
