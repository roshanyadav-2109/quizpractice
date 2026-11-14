'use client'

import { useEffect, useRef } from 'react'

const TAB_KEY = 'qs-welcome-audio-played'
const API_SRC = 'https://www.youtube.com/iframe_api'

interface Player {
  playVideo(): void
  setVolume(volume: number): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  destroy(): void
}

interface YouTube {
  Player: new (
    element: HTMLElement,
    options: {
      width: number
      height: number
      videoId: string
      playerVars: Record<string, string | number>
      events: { onReady: (event: { target: Player }) => void }
    },
  ) => Player
}

let apiPromise: Promise<YouTube> | null = null

function loadYouTube(): Promise<YouTube> {
  const browser = window as Window & { YT?: YouTube; onYouTubeIframeAPIReady?: () => void }
  if (browser.YT?.Player) return Promise.resolve(browser.YT)
  apiPromise ??= new Promise<YouTube>((resolve, reject) => {
    const previous = browser.onYouTubeIframeAPIReady
    browser.onYouTubeIframeAPIReady = () => {
      previous?.()
      if (browser.YT) resolve(browser.YT)
      else reject(new Error('YouTube API did not initialise'))
    }
    const script = document.createElement('script')
    script.src = API_SRC
    script.async = true
    script.onerror = () => {
      apiPromise = null
      reject(new Error('YouTube API failed to load'))
    }
    document.head.appendChild(script)
  })
  return apiPromise
}

function isWithinSchedule(startsAt: string | null, endsAt: string | null): boolean {
  const now = Date.now()
  const starts = startsAt ? Date.parse(startsAt) : Number.NEGATIVE_INFINITY
  const ends = endsAt ? Date.parse(endsAt) : Number.POSITIVE_INFINITY
  return (Number.isFinite(starts) && now < starts) ? false : now < ends
}

/** A silent-to-the-layout YouTube player for the admin-scheduled welcome sound. */
export function WelcomeAudio() {
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<Player | null>(null)
  const attempted = useRef(false)
  const config = useRef<{ videoId: string; duration: number } | null>(null)

  useEffect(() => {
    let alive = true
    let stopTimer: number | undefined

    const play = async () => {
      if (!alive || !config.current || !host.current) return
      // If autoplay was rejected, a later user gesture must be able to retry
      // the existing player instead of creating a second one.
      if (player.current) {
        player.current.playVideo()
        return
      }
      if (attempted.current) return
      attempted.current = true
      try {
        const YT = await loadYouTube()
        if (!alive || !host.current || !config.current) return
        const current = config.current
        player.current = new YT.Player(host.current, {
          width: 1,
          height: 1,
          videoId: current.videoId,
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            end: current.duration,
            fs: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
          },
          events: {
            onReady: ({ target }) => {
              target.setVolume(100)
              target.seekTo(0, true)
              target.playVideo()
              stopTimer = window.setTimeout(() => target.destroy(), current.duration * 1000)
            },
          },
        })
      } catch {
        // A blocked/failed welcome sound should never affect page use.
      }
    }

    const onFirstGesture = () => void play()
    const load = async () => {
      try {
        if (sessionStorage.getItem(TAB_KEY)) return
        const response = await fetch('/api/site-audio', { cache: 'no-store' })
        const value = (await response.json()) as {
          enabled?: boolean
          videoId?: string
          duration?: number
          startsAt?: string | null
          endsAt?: string | null
        }
        if (!alive || !value.enabled || !value.videoId || !isWithinSchedule(value.startsAt ?? null, value.endsAt ?? null)) return
        sessionStorage.setItem(TAB_KEY, '1')
        config.current = { videoId: value.videoId, duration: Math.min(Math.max(value.duration ?? 10, 1), 600) }
        window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true })
        window.addEventListener('keydown', onFirstGesture, { once: true, passive: true })
        void play()
      } catch {
        // Storage, network and autoplay failures are intentionally non-blocking.
      }
    }

    void load()
    return () => {
      alive = false
      window.removeEventListener('pointerdown', onFirstGesture)
      window.removeEventListener('keydown', onFirstGesture)
      if (stopTimer) window.clearTimeout(stopTimer)
      player.current?.destroy()
      player.current = null
    }
  }, [])

  return <div ref={host} aria-hidden="true" className="pointer-events-none fixed -left-[10000px] top-0 h-px w-px overflow-hidden" />
}
