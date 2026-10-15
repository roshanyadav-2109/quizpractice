'use client'

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CornersIn,
  CornersOut,
  Pause,
  Play,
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

type Phase = 'loading' | 'cover' | 'playing' | 'paused' | 'ended' | 'error'

export function CleanPlayer({
  video,
  title,
  autoplay = false,
  fill = false,
}: {
  video: YouTubeRef
  /** What the video is, for screen readers ("Video solution"). */
  title: string
  /** Start playing as soon as the player is ready (the student has already asked for the video). */
  autoplay?: boolean
  /** Fill the parent's height instead of keeping 16:9 by width. */
  fill?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<YTPlayer | null>(null)
  const hideTimer = useRef<number | undefined>(undefined)
  const labelId = useId()

  const [phase, setPhase] = useState<Phase>('loading')
  const [buffering, setBuffering] = useState(false)
  const [time, setTime] = useState(video.start ?? 0)
  const [duration, setDuration] = useState(0)
  const [loaded, setLoaded] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [speedOpen, setSpeedOpen] = useState(false)
  const [muted, setMuted] = useState(false)
  /** In the browser's own full screen. */
  const [native, setNative] = useState(false)
  /** Filling the window instead, where the browser has no full screen for a page element (an iPhone). */
  const [pseudo, setPseudo] = useState(false)
  const full = native || pseudo
  const [controlsShown, setControlsShown] = useState(true)

  // The warm-up under the cover (see WARM_MS). Refs, because YouTube's callbacks are made once.
  const warming = useRef(false)
  const warmed = useRef(false)
  const warmTimer = useRef<number | undefined>(undefined)
  /** Whether the student wants the sound off: the warm-up mutes, and puts this back after. */
  const wantsMuted = useRef(false)

  /** Plays the video under the cover, muted, then from its start in view. */
  const warmUp = useCallback(
    (p: YTPlayer) => {
      warming.current = true
      setPhase('loading')
      p.mute()
      // From the start: after the end, playing on from where it stopped would only end again.
      p.seekTo(video.start ?? 0, true)
      p.playVideo()
    },
    [video.start],
  )

  // Make the YouTube player inside the oversized host, once per video.
  useEffect(() => {
    let cancelled = false
    let made: YTPlayer | null = null
    loadApi()
      .then((YT) => {
        if (cancelled || !host.current) return
        const mount = document.createElement('div')
        host.current.replaceChildren(mount)
        made = new YT.Player(mount, {
          host: 'https://www.youtube-nocookie.com',
          videoId: video.id,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: autoplay ? 1 : 0,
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
              if (cancelled) return
              player.current = target
              setDuration(target.getDuration() || 0)
              wantsMuted.current = target.isMuted()
              setMuted(wantsMuted.current)
              setPhase('cover')
              if (autoplay) warmUp(target)
            },
            onStateChange: ({ data, target }) => {
              if (cancelled) return
              setBuffering(data === STATE.BUFFERING)
              if (warming.current) {
                // Under the cover: once it has really played a moment, back to the start, sound as wanted, and show it.
                if (data === STATE.PLAYING && warmTimer.current === undefined) {
                  warmTimer.current = window.setTimeout(() => {
                    warmTimer.current = undefined
                    warming.current = false
                    warmed.current = true
                    target.seekTo(video.start ?? 0, true)
                    if (!wantsMuted.current) target.unMute()
                    setTime(video.start ?? 0)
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
                setPhase((current) => (current === 'cover' ? current : 'paused'))
              } else if (data === STATE.ENDED) {
                // Our cover goes up at once, so YouTube's end screen of other videos is never seen. Playing again
                // starts under the cover too.
                setPhase('ended')
                warmed.current = false
                target.pauseVideo()
              }
            },
            onError: () => {
              if (!cancelled) setPhase('error')
            },
          },
        })
      })
      .catch(() => {
        if (!cancelled) setPhase('error')
      })
    return () => {
      cancelled = true
      player.current = null
      warming.current = false
      warmed.current = false
      window.clearTimeout(warmTimer.current)
      warmTimer.current = undefined
      made?.destroy()
    }
  }, [video.id, video.start, autoplay, warmUp])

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

  /** Controls show on any movement or touch, and fade after a moment while the video plays. */
  const wake = useCallback(() => {
    setControlsShown(true)
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => setControlsShown(false), HIDE_CONTROLS_MS)
  }, [])

  function play() {
    const p = player.current
    if (!p) return
    if (!warmed.current) {
      if (!warming.current) warmUp(p)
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
    if (phase === 'ended') setPhase('paused')
    wake()
  }

  function changeSpeed(rate: number) {
    player.current?.setPlaybackRate(rate)
    setSpeed(rate)
    setSpeedOpen(false)
    wake()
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
    else return
    event.preventDefault()
  }

  const covered = phase === 'loading' || phase === 'cover' || phase === 'ended' || phase === 'error'
  const showControls = !covered && (controlsShown || phase === 'paused' || speedOpen)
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
      <div className="pointer-events-none absolute top-1/2 left-1/2 aspect-video w-[min(100cqw,calc(100cqh*16/9))] -translate-x-1/2 -translate-y-1/2 overflow-hidden">
        <div ref={host} aria-hidden="true" className="absolute inset-x-0 top-[-100%] h-[300%] [&_iframe]:h-full [&_iframe]:w-full" />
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
          {phase !== 'error' ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
              alt=""
              className="absolute inset-0 h-full w-full object-cover opacity-60"
              draggable={false}
            />
          ) : null}
          {phase === 'error' ? (
            <p className="relative px-6 text-center text-ui text-white/80">The video could not be played. Try again in a moment.</p>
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
              onClick={() => setSpeedOpen((open) => !open)}
              aria-expanded={speedOpen}
              aria-label={`Playback speed, now ${speed}×`}
              className="h-8 rounded-[4px] px-2 text-meta font-medium text-white/90 tabular-nums hover:bg-white/15"
            >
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
