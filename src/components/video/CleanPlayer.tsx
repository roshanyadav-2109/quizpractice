'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CornersIn,
  CornersOut,
  Gauge,
  Pause,
  Play,
  SlidersHorizontal,
  SpeakerHigh,
  SpeakerSlash,
} from '@/components/ui/icons'
import type { YouTubeRef } from '@/lib/youtube/url'

/*
  The site's own video player, for explanation videos kept on YouTube.

  Students see the video and our controls, never YouTube's: no title bar, no channel name, no logo, no "Watch on
  YouTube", no pause panel of more videos and no end screen of suggestions. How:

    - YouTube's player is loaded with its own controls, keyboard and annotations off (controls=0, disablekb, ...).
    - It is made three times as tall as the box it sits in and moved up by one box: YouTube centres the picture in its
      frame, so the picture fills our box exactly, while everything YouTube draws along its edges (the title bar at the
      top, the logo and the "More videos" panel at the bottom) lies outside the box and is cut off.
    - A clear layer covers the whole player, so no click, tap or right-click ever reaches YouTube.
    - Before the first play and after the end, our own cover hides the player, so neither YouTube's red play button nor
      its end screen of other videos is ever seen.
    - YouTube also draws a few things over the middle of the picture in the first seconds of playing (a pause sign, and
      in some browsers a small logo), where no cropping reaches. So the video starts under our cover, muted, and plays
      there for a moment (WARM_MS); then it goes back to the start, the sound comes on and the cover lifts.
    - Play, pause, seeking, speed, sound and full screen are ours, driven through YouTube's player API.
*/

// ---------------------------------------------------------------------------
// YouTube's player API, loaded once for the whole site
// ---------------------------------------------------------------------------

interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getDuration(): number
  getVideoLoadedFraction(): number
  getPlayerState(): number
  setPlaybackRate(rate: number): void
  mute(): void
  unMute(): void
  isMuted(): boolean
  setVolume(volume: number): void
  getVolume(): number
  getPlaybackQuality(): string
  destroy(): void
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      host?: string
      videoId: string
      width?: string | number
      height?: string | number
      playerVars?: Record<string, string | number>
      events?: {
        onReady?: (event: { target: YTPlayer }) => void
        onStateChange?: (event: { data: number; target: YTPlayer }) => void
        onError?: (event: { data: number }) => void
      }
    },
  ) => YTPlayer
}

/** The page's window as YouTube's API sees it. (The study music player types the same globals for its own needs.) */
const page = () => window as unknown as { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }

const IFRAME_API = 'https://www.youtube.com/iframe_api'

const STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const

let api: Promise<YTNamespace> | null = null
function loadApi(): Promise<YTNamespace> {
  const w = page()
  if (w.YT?.Player) return Promise.resolve(w.YT)
  api ??= new Promise<YTNamespace>((resolve, reject) => {
    // Waits for YouTube's ready call, passing it on to whoever else was waiting (the study music player).
    const previous = w.onYouTubeIframeAPIReady
    w.onYouTubeIframeAPIReady = () => {
      previous?.()
      if (w.YT) resolve(w.YT)
    }
    // Already on its way (the music player asked first): one copy of the script is enough.
    if (document.querySelector(`script[src="${IFRAME_API}"]`)) return
    const script = document.createElement('script')
    script.src = IFRAME_API
    script.async = true
    script.onerror = () => {
      api = null
      reject(new Error('The video player could not be loaded.'))
    }
    document.head.appendChild(script)
  })
  return api
}

// ---------------------------------------------------------------------------
// The player
// ---------------------------------------------------------------------------

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const
/** The speed a student last chose, kept on the device so the next video plays at it too. */
const SPEED_KEY = 'qs-video-speed'

function savedSpeed(): number {
  try {
    const value = Number(localStorage.getItem(SPEED_KEY))
    return (SPEEDS as readonly number[]).includes(value) ? value : 1
  } catch {
    return 1
  }
}
type QualityChoice = 'auto' | 'high' | 'standard' | 'saver'
const QUALITY_CHOICES: { value: QualityChoice; label: string; note: string }[] = [
  { value: 'auto', label: 'Auto', note: 'follows your connection' },
  { value: 'high', label: 'High', note: 'up to 1080p' },
  { value: 'standard', label: 'Standard', note: 'up to 720p' },
  { value: 'saver', label: 'Data saver', note: 'smaller picture' },
]
/** The quality a student last chose, kept on the device. Auto is the default and is not stored. */
const QUALITY_KEY = 'qs-video-quality'

function savedQuality(): QualityChoice {
  try {
    const value = localStorage.getItem(QUALITY_KEY)
    return value === 'high' || value === 'standard' || value === 'saver' ? value : 'auto'
  } catch {
    return 'auto'
  }
}

/**
 * YouTube's own Auto picks a stream from the size of its frame and from the connection, and an embed cannot be told
 * a quality (that call is gone). So the quality is steered through the frame: it is drawn at this many CSS pixels
 * wide and scaled to fit the picture, and YouTube chooses within what the connection allows.
 */
const FRAME_WIDTH = { high: 1920, standard: 1280, saver: 640 } as const

type NetworkInformation = EventTarget & { saveData?: boolean; effectiveType?: string; downlink?: number }
const connectionOf = () => (navigator as Navigator & { connection?: NetworkInformation }).connection

/** Is the connection good enough to give YouTube's Auto a full-size frame? Browsers without the API are assumed to be. */
function connectionAllowsFullFrame(): boolean {
  const connection = connectionOf()
  if (!connection) return true
  if (connection.saveData) return false
  if (connection.effectiveType && connection.effectiveType !== '4g') return false
  return connection.downlink === undefined || connection.downlink >= 3
}

/** What YouTube calls the quality it is playing, in the words on its own menu. */
const LEVEL_NAMES: Record<string, string> = {
  tiny: '144p',
  small: '240p',
  medium: '360p',
  large: '480p',
  hd720: '720p',
  hd1080: '1080p',
  hd1440: '1440p',
  hd2160: '2160p',
  highres: '4K',
}

/** How long the video plays under the cover, muted, before it is shown: YouTube's start-up marks are gone by then. */
const WARM_MS = 2500
const HIDE_CONTROLS_MS = 2500

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rest = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`
}

type Phase = 'cover' | 'loading' | 'playing' | 'paused' | 'ended' | 'error'

/**
 * Where the video comes from: already known (the teacher's and the admins' screens), or asked for when Play is
 * pressed (students: see /api/video), so the page never holds it before then.
 */
export type VideoSource = YouTubeRef | (() => Promise<YouTubeRef>)

export function CleanPlayer({
  source,
  title,
  autoplay = false,
  fill = false,
}: {
  source: VideoSource
  /** What the video is, for screen readers ("Video solution"). */
  title: string
  /** Start playing at once (the student has already asked for the video by opening it). */
  autoplay?: boolean
  /** Fill the parent's height instead of keeping 16:9 by width. */
  fill?: boolean
}) {
  const known = typeof source === 'function' ? null : source
  const box = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<YTPlayer | null>(null)
  const hideTimer = useRef<number | undefined>(undefined)
  const labelId = useId()

  const [phase, setPhase] = useState<Phase>(autoplay ? 'loading' : 'cover')
  const [problem, setProblem] = useState<string | null>(null)
  const [buffering, setBuffering] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [loaded, setLoaded] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [speedOpen, setSpeedOpen] = useState(false)
  const [qualityOpen, setQualityOpen] = useState(false)
  const [quality, setQuality] = useState<QualityChoice>('auto')
  /** Whether Auto may use a full-size frame now: it follows the connection as it changes. */
  const [fullFrame, setFullFrame] = useState(true)
  /** What YouTube is playing now, as it names it ("360p"). */
  const [level, setLevel] = useState('')
  /** The width of the visible picture. */
  const [pictureWidth, setPictureWidth] = useState(0)
  const picture = useRef<HTMLDivElement>(null)
  const [muted, setMuted] = useState(false)
  /** In the browser's own full screen. */
  const [native, setNative] = useState(false)
  /** Filling the window instead, where the browser has no full screen for a page element (an iPhone). */
  const [pseudo, setPseudo] = useState(false)
  const full = native || pseudo
  const [controlsShown, setControlsShown] = useState(true)

  // One play from Play to the end is a session: a newer one makes everything an older one still sends ignored.
  const session = useRef(0)
  const warming = useRef(false)
  const warmTimer = useRef<number | undefined>(undefined)
  /** Where the video starts (a link may start it part-way). */
  const startAt = useRef(0)
  /** Whether the student wants the sound off: the warm-up mutes, and puts this back after. */
  const wantsMuted = useRef(false)

  /**
   * Takes YouTube's player down and forgets the video: when it ends, and when the student leaves. Nothing of it stays
   * in the page; playing it again asks for it again.
   */
  const teardown = useCallback(() => {
    session.current += 1
    window.clearTimeout(warmTimer.current)
    warmTimer.current = undefined
    warming.current = false
    player.current?.destroy()
    player.current = null
    host.current?.replaceChildren()
  }, [])

  /** Asks for the video, makes YouTube's player, and plays it under the cover, muted, until it can be shown. */
  const start = useCallback(async () => {
    teardown()
    const mine = session.current
    // The student's saved choice, and the connection as it is now.
    setQuality(savedQuality())
    setFullFrame(connectionAllowsFullFrame())
    setPhase('loading')
    setProblem(null)
    setBuffering(false)
    try {
      const video = typeof source === 'function' ? await source() : source
      const YT = await loadApi()
      if (mine !== session.current || !host.current) return
      startAt.current = video.start ?? 0
      setTime(startAt.current)
      const mount = document.createElement('div')
      host.current.replaceChildren(mount)
      warming.current = true
      new YT.Player(mount, {
        host: 'https://www.youtube-nocookie.com',
        videoId: video.id,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          mute: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          rel: 0,
          playsinline: 1,
          cc_load_policy: 0,
          ...(video.start ? { start: video.start } : {}),
          origin: window.location.origin,
        },
        events: {
          onReady: ({ target }) => {
            if (mine !== session.current) {
              target.destroy()
              return
            }
            player.current = target
            setDuration(target.getDuration() || 0)
            target.mute()
            target.playVideo()
          },
          onStateChange: ({ data, target }) => {
            if (mine !== session.current) return
            setBuffering(data === STATE.BUFFERING)
            if (warming.current) {
              // Under the cover: once it has really played a moment, back to the start, sound as wanted, and show it.
              if (data === STATE.PLAYING && warmTimer.current === undefined) {
                warmTimer.current = window.setTimeout(() => {
                  if (mine !== session.current) return
                  warmTimer.current = undefined
                  warming.current = false
                  target.seekTo(startAt.current, true)
                  if (!wantsMuted.current) target.unMute()
                  const remembered = savedSpeed()
                  if (remembered !== 1) target.setPlaybackRate(remembered)
                  setSpeed(remembered)
                  setTime(startAt.current)
                  setDuration(target.getDuration() || 0)
                  setPhase('playing')
                }, WARM_MS)
              }
              return
            }
            if (data === STATE.PLAYING) {
              setPhase('playing')
              setDuration(target.getDuration() || 0)
            } else if (data === STATE.PAUSED) {
              setPhase('paused')
            } else if (data === STATE.ENDED) {
              // Our cover goes up at once, so YouTube's end screen of other videos is never seen, and the player goes.
              setPhase('ended')
              teardown()
            }
          },
          onError: () => {
            if (mine !== session.current) return
            setPhase('error')
            teardown()
          },
        },
      })
    } catch (failure) {
      if (mine !== session.current) return
      setProblem(failure instanceof Error ? failure.message : null)
      setPhase('error')
    }
  }, [source, teardown])

  // Opened to play (the floating video): start at once. Leaving takes the player down either way.
  useEffect(() => {
    const soon = autoplay ? window.setTimeout(() => void start(), 0) : undefined
    return () => {
      window.clearTimeout(soon)
      teardown()
    }
    // Once, when the player appears: `start` changes with every render of a parent that passes a fresh loader.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The clock and the loaded bar, while the video runs.
  useEffect(() => {
    if (phase !== 'playing' && phase !== 'paused') return
    const tick = () => {
      const p = player.current
      if (!p) return
      setTime(p.getCurrentTime() || 0)
      setLoaded(p.getVideoLoadedFraction() || 0)
    }
    tick()
    const timer = window.setInterval(tick, 250)
    return () => window.clearInterval(timer)
  }, [phase])

  // Full screen: the browser's own where it has one, and leaving it (Esc) is noticed.
  useEffect(() => {
    const onChange = () => setNative(document.fullscreenElement === box.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(() => () => window.clearTimeout(hideTimer.current), [])

  // The picture's width, so the frame handed to YouTube can be scaled to fit it.
  useLayoutEffect(() => {
    const element = picture.current
    if (!element) return
    const measure = () => setPictureWidth(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Auto follows the connection as it changes while the video plays.
  useEffect(() => {
    const connection = connectionOf()
    const onChange = () => setFullFrame(connectionAllowsFullFrame())
    connection?.addEventListener('change', onChange)
    return () => connection?.removeEventListener('change', onChange)
  }, [])

  // What YouTube is playing, for the menu.
  useEffect(() => {
    if (phase !== 'playing' && phase !== 'paused') return
    const read = () => setLevel(LEVEL_NAMES[player.current?.getPlaybackQuality() ?? ''] ?? '')
    read()
    const timer = window.setInterval(read, 2000)
    return () => window.clearInterval(timer)
  }, [phase])

  /** Controls show on any movement or touch, and fade after a moment while the video plays. */
  const wake = useCallback(() => {
    setControlsShown(true)
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => setControlsShown(false), HIDE_CONTROLS_MS)
  }, [])

  function play() {
    const p = player.current
    if (phase === 'cover' || phase === 'ended' || phase === 'error' || !p) {
      if (phase !== 'loading') void start()
      return
    }
    p.playVideo()
    setPhase('playing')
    wake()
  }

  function pause() {
    player.current?.pauseVideo()
    setPhase('paused')
    setControlsShown(true)
  }

  function toggle() {
    if (phase === 'playing') pause()
    else play()
  }

  function seek(to: number) {
    const p = player.current
    if (!p) return
    const target = Math.min(Math.max(0, to), Math.max(0, duration - 0.5))
    p.seekTo(target, true)
    setTime(target)
    wake()
  }

  function changeQuality(choice: QualityChoice) {
    setQuality(choice)
    setQualityOpen(false)
    try {
      if (choice === 'auto') localStorage.removeItem(QUALITY_KEY)
      else localStorage.setItem(QUALITY_KEY, choice)
    } catch {
      // Storage off: the choice holds for this video only.
    }
    wake()
  }

  function changeSpeed(rate: number) {
    player.current?.setPlaybackRate(rate)
    setSpeed(rate)
    setSpeedOpen(false)
    try {
      if (rate === 1) localStorage.removeItem(SPEED_KEY)
      else localStorage.setItem(SPEED_KEY, String(rate))
    } catch {
      // Storage off: the speed holds for this video only.
    }
    wake()
  }

  /** One step faster or slower (the > and < keys). */
  function stepSpeed(direction: 1 | -1) {
    const index = SPEEDS.indexOf(speed as (typeof SPEEDS)[number])
    const next = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (index < 0 ? 2 : index) + direction))]
    if (next !== speed) changeSpeed(next)
  }

  function toggleMute() {
    const p = player.current
    if (!p) return
    if (p.isMuted()) p.unMute()
    else p.mute()
    wantsMuted.current = !muted
    setMuted(!muted)
    wake()
  }

  function toggleFull() {
    const element = box.current
    if (!element) return
    if (pseudo) {
      setPseudo(false)
      return
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {})
      return
    }
    if (typeof element.requestFullscreen === 'function') {
      element.requestFullscreen().catch(() => setPseudo(true))
    } else {
      // An iPhone has no full screen for a page element: the box fills the window instead.
      setPseudo(true)
    }
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLInputElement) return
    const key = event.key.toLowerCase()
    if (key === ' ' || key === 'k') toggle()
    else if (key === 'arrowleft' || key === 'j') seek(time - (key === 'j' ? 10 : 5))
    else if (key === 'arrowright' || key === 'l') seek(time + (key === 'l' ? 10 : 5))
    else if (key === 'f') toggleFull()
    else if (key === 'm') toggleMute()
    else if (key === '>' || key === '.') stepSpeed(1)
    else if (key === '<' || key === ',') stepSpeed(-1)
    else return
    event.preventDefault()
  }

  const covered = phase === 'loading' || phase === 'cover' || phase === 'ended' || phase === 'error'
  const showControls = !covered && (controlsShown || phase === 'paused' || speedOpen || qualityOpen)

  // The frame YouTube is given: on Auto never smaller than the picture, and as large as 1080p while the connection
  // allows; where the student chose, that size.
  const frameWidth = quality === 'auto' ? Math.max(pictureWidth, fullFrame ? FRAME_WIDTH.high : 0) || 1 : FRAME_WIDTH[quality]
  const frameScale = pictureWidth > 0 ? pictureWidth / frameWidth : 1
  const ratio = duration > 0 ? Math.min(1, time / duration) : 0

  return (
    <div
      ref={box}
      role="region"
      aria-labelledby={labelId}
      tabIndex={0}
      onKeyDown={onKey}
      onMouseMove={phase === 'playing' ? wake : undefined}
      onTouchStart={wake}
      onContextMenu={(event) => event.preventDefault()}
      className={`group relative isolate overflow-hidden bg-black [container-type:size] text-white outline-none select-none focus-visible:ring-2 focus-visible:ring-accent ${
        pseudo ? 'fixed inset-0 z-[100]' : fill ? 'h-full w-full' : 'aspect-video w-full'
      }`}
    >
      <span id={labelId} className="sr-only">
        {title}
      </span>

      {/* The picture: always 16:9 and whole, centred with black bars where the box is another shape (full screen on a
          wider or taller screen). Inside it, YouTube's player is three pictures tall, the middle one showing. */}
      <div
        ref={picture}
        className="pointer-events-none absolute top-1/2 left-1/2 aspect-video w-[min(100cqw,calc(100cqh*16/9))] -translate-x-1/2 -translate-y-1/2 overflow-hidden"
      >
        <div
          ref={host}
          aria-hidden="true"
          className="absolute top-0 left-0 [&_iframe]:h-full [&_iframe]:w-full"
          // Three pictures tall, the middle one showing, drawn at the frame width and scaled down to the picture.
          style={{
            width: frameWidth,
            height: ((frameWidth * 9) / 16) * 3,
            transformOrigin: '0 0',
            transform: `scale(${frameScale}) translateY(-33.3333%)`,
          }}
        />
      </div>

      {/* The clear layer: every click is ours, none reaches YouTube. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={covered ? undefined : toggle}
        onDoubleClick={covered ? undefined : toggleFull}
        className="absolute inset-0 z-10 cursor-pointer bg-transparent"
      />

      {buffering && !covered ? (
        <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 z-20 h-10 w-10 -translate-x-1/2 -translate-y-1/2 animate-spin rounded-full border-2 border-white/30 border-t-white" />
      ) : null}

      {/* Our cover: before the first play, after the end, and while anything goes wrong. */}
      {covered ? (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black">
          {phase !== 'error' && known ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`https://i.ytimg.com/vi/${known.id}/hqdefault.jpg`}
              alt=""
              className="absolute inset-0 h-full w-full object-cover opacity-60"
              draggable={false}
            />
          ) : null}
          {phase === 'error' ? (
            <div className="relative flex flex-col items-center gap-3 px-6 text-center">
              <p className="text-ui text-white/80">{problem ?? 'The video could not be played.'}</p>
              <button type="button" onClick={play} className="rounded-full bg-white px-4 py-2 text-ui font-medium text-stone-950">
                Try again
              </button>
            </div>
          ) : phase === 'loading' ? (
            <span aria-label="Loading the video" className="relative h-12 w-12 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          ) : (
            <button
              type="button"
              onClick={play}
              aria-label={phase === 'ended' ? 'Watch again' : 'Play the video'}
              className="relative flex items-center gap-2 rounded-full bg-white px-5 py-3 text-ui font-medium text-stone-950 shadow-lg transition-transform hover:scale-105"
            >
              {phase === 'ended' ? <ArrowCounterClockwise size={18} weight="bold" aria-hidden="true" /> : <Play size={18} weight="fill" aria-hidden="true" />}
              {phase === 'ended' ? 'Watch again' : 'Play'}
            </button>
          )}
        </div>
      ) : null}

      {/* Our controls. */}
      <div
        className={`absolute inset-x-0 bottom-0 z-40 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 pt-8 pb-2 transition-opacity duration-200 ${
          showControls ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <input
          type="range"
          min={0}
          max={Math.max(1, duration)}
          step={0.1}
          value={Math.min(time, duration || 0)}
          onChange={(event) => seek(Number(event.target.value))}
          aria-label="Seek"
          aria-valuetext={`${clock(time)} of ${clock(duration)}`}
          className="block h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/25 accent-white"
          style={{
            background: `linear-gradient(to right, #fff ${ratio * 100}%, rgba(255,255,255,0.45) ${ratio * 100}%, rgba(255,255,255,0.45) ${loaded * 100}%, rgba(255,255,255,0.2) ${loaded * 100}%)`,
          }}
        />
        <div className="mt-1.5 flex items-center gap-1">
          <ControlButton label={phase === 'playing' ? 'Pause (K)' : 'Play (K)'} onClick={toggle}>
            {phase === 'playing' ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
          </ControlButton>
          <ControlButton label="Back 10 seconds (J)" onClick={() => seek(time - 10)}>
            <ArrowCounterClockwise size={18} />
          </ControlButton>
          <ControlButton label="Forward 10 seconds (L)" onClick={() => seek(time + 10)}>
            <ArrowClockwise size={18} />
          </ControlButton>
          <ControlButton label={muted ? 'Sound on (M)' : 'Mute (M)'} onClick={toggleMute}>
            {muted ? <SpeakerSlash size={18} /> : <SpeakerHigh size={18} />}
          </ControlButton>
          <span className="ml-1 text-meta text-white/85 tabular-nums">
            {clock(time)} / {clock(duration)}
          </span>
          <div className="relative ml-auto">
            <button
              type="button"
              onClick={() => {
                setSpeedOpen((open) => !open)
                setQualityOpen(false)
              }}
              aria-expanded={speedOpen}
              aria-label={`Playback speed, now ${speed}× (< and > keys)`}
              title="Playback speed (< and > keys)"
              className={`flex h-8 items-center gap-1.5 rounded-[4px] px-2 text-meta font-medium tabular-nums hover:bg-white/15 ${
                speed === 1 ? 'text-white/90' : 'bg-white/15 text-white'
              }`}
            >
              <Gauge size={16} aria-hidden="true" />
              <span className="max-sm:hidden">Speed</span>
              {speed}×
            </button>
            {speedOpen ? (
              <ul className="absolute right-0 bottom-full mb-1 overflow-hidden rounded-[6px] bg-black/90 py-1 text-meta shadow-lg">
                {SPEEDS.map((rate) => (
                  <li key={rate}>
                    <button
                      type="button"
                      onClick={() => changeSpeed(rate)}
                      className={`block w-full px-4 py-1.5 text-left tabular-nums hover:bg-white/15 ${rate === speed ? 'font-semibold text-white' : 'text-white/75'}`}
                    >
                      {rate === 1 ? 'Normal' : `${rate}×`}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setQualityOpen((open) => !open)
                setSpeedOpen(false)
              }}
              aria-expanded={qualityOpen}
              aria-label={`Video quality, ${quality}${level ? `, now ${level}` : ''}`}
              title="Video quality"
              className={`flex h-8 items-center gap-1.5 rounded-[4px] px-2 text-meta font-medium tabular-nums hover:bg-white/15 ${
                quality === 'auto' ? 'text-white/90' : 'bg-white/15 text-white'
              }`}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              <span className="max-sm:hidden">Quality</span>
              {level}
            </button>
            {qualityOpen ? (
              <div className="absolute right-0 bottom-full mb-1 w-60 overflow-hidden rounded-[6px] bg-black/90 py-1 text-meta shadow-lg">
                <p className="px-4 pt-1 pb-1.5 text-white/60">{level ? `Playing at ${level}` : 'Starting'}</p>
                <ul>
                  {QUALITY_CHOICES.map((choice) => (
                    <li key={choice.value}>
                      <button
                        type="button"
                        onClick={() => changeQuality(choice.value)}
                        className={`block w-full px-4 py-1.5 text-left hover:bg-white/15 ${choice.value === quality ? 'font-semibold text-white' : 'text-white/75'}`}
                      >
                        {choice.label}
                        <span className="ml-1.5 font-normal text-white/50">{choice.note}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="px-4 pt-1.5 pb-1 text-white/50">YouTube makes the final choice from your connection.</p>
              </div>
            ) : null}
          </div>
          <ControlButton label={full ? 'Exit full screen (F)' : 'Full screen (F)'} onClick={toggleFull}>
            {full ? <CornersIn size={18} /> : <CornersOut size={18} />}
          </ControlButton>
        </div>
      </div>

      {/* Paused: a large play button in the middle, ours. */}
      {phase === 'paused' ? (
        <button
          type="button"
          onClick={play}
          aria-label="Play"
          className="absolute top-1/2 left-1/2 z-30 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white transition-transform hover:scale-105"
        >
          <Play size={26} weight="fill" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

function ControlButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex h-8 w-8 items-center justify-center rounded-[4px] text-white/90 transition-colors hover:bg-white/15 hover:text-white"
    >
      {children}
    </button>
  )
}
