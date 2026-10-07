'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { MusicNotes, Stop, X } from '@/components/ui/icons'
import { SOUNDS, startSound, type SoundHandle, type SoundId } from '@/lib/music/engine'

/**
 * Optional calm background sound for the practice screens: a button in the header opens a small panel.
 *
 *  - Off until pressed, and silent. Nothing is loaded and nothing plays until the student picks a sound.
 *  - The sound is made in the browser (src/lib/music/engine.ts): no video, no window, no ad, no download, nothing
 *    to license. Nothing on the screen changes while it plays except a small dot on the button.
 *  - Closing the panel keeps the sound going, so it never covers the question; "Stop" ends it, and so does leaving
 *    the practice screen.
 *  - The last sound and the volume are remembered on this device. Whether it is playing is not: it never starts by itself.
 */

const KEY = 'qs-focus-sound'

interface Prefs {
  sound: SoundId
  /** 0 to 100. */
  volume: number
}

const DEFAULTS: Prefs = { sound: 'rain', volume: 35 }

function readPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null
    if (!saved) return DEFAULTS
    const known = SOUNDS.some((sound) => sound.id === saved.sound)
    const volume = typeof saved.volume === 'number' && saved.volume >= 0 && saved.volume <= 100 ? saved.volume : DEFAULTS.volume
    return { sound: known && saved.sound ? saved.sound : DEFAULTS.sound, volume }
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

export function FocusMusic() {
  const panelId = useId()
  const [open, setOpen] = useState(false)
  // Read on the client only. Nothing drawn while the panel is closed depends on it, so the server's markup and
  // the first client render still agree.
  const [prefs, setPrefs] = useState<Prefs>(() => (typeof window === 'undefined' ? DEFAULTS : readPrefs()))
  const [playing, setPlaying] = useState<SoundId | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const handle = useRef<SoundHandle | null>(null)

  // Leaving the screen ends the sound.
  useEffect(() => () => handle.current?.stop(), [])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  function remember(next: Partial<Prefs>) {
    const merged = { ...prefs, ...next }
    setPrefs(merged)
    writePrefs(merged)
  }

  function play(sound: SoundId) {
    handle.current?.stop()
    const started = startSound(sound, prefs.volume / 100)
    handle.current = started
    setUnsupported(started === null)
    setPlaying(started ? sound : null)
    remember({ sound })
  }

  function stop() {
    handle.current?.stop()
    handle.current = null
    setPlaying(null)
  }

  function louder(volume: number) {
    remember({ volume })
    handle.current?.setVolume(volume / 100)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        title="Calm background sound"
        className={`relative flex h-10 shrink-0 items-center justify-center gap-2 rounded-control px-2.5 text-ui text-ink transition-colors hover:bg-surface-2 sm:px-3 ${open ? 'bg-surface-2' : ''}`}
      >
        <MusicNotes size={20} aria-hidden="true" />
        <span className="hidden lg:inline">Music</span>
        {playing ? <span aria-hidden="true" className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-correct" /> : null}
        <span className="sr-only">{playing ? 'Calm sound is playing. Open its controls.' : 'Open the calm sound controls.'}</span>
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Calm background sound"
          className="fixed top-[4.25rem] right-3 z-40 w-[min(20rem,calc(100vw-1.5rem))] rounded-card border border-rule bg-surface p-3"
        >
          <div className="flex items-center gap-2">
            <p className="flex-1 text-ui font-medium text-ink">Calm sound</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close this panel (the sound keeps playing)"
              title="Close (the sound keeps playing)"
              className="flex h-8 w-8 items-center justify-center rounded-control text-ink-muted hover:bg-surface-2 hover:text-ink"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <ul className="mt-2 flex flex-col">
            {SOUNDS.map((sound) => {
              const on = playing === sound.id
              const last = !playing && prefs.sound === sound.id
              return (
                <li key={sound.id}>
                  <button
                    type="button"
                    onClick={() => (on ? stop() : play(sound.id))}
                    aria-pressed={on}
                    className={`flex w-full items-center gap-3 rounded-control px-2.5 py-2 text-left transition-colors hover:bg-surface-2 ${on ? 'bg-surface-2' : ''}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-ui text-ink">{sound.name}</span>
                      <span className="block text-micro text-ink-muted">{sound.note}</span>
                    </span>
                    <span className="text-micro text-ink-faint">{on ? 'Playing' : last ? 'Last used' : ''}</span>
                  </button>
                </li>
              )
            })}
          </ul>

          <div className="mt-2 border-t border-rule pt-3">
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

          {unsupported ? (
            <p role="alert" className="mt-2 text-micro text-incorrect">
              This browser cannot play sound from the page. Try a current Chrome, Safari or Firefox.
            </p>
          ) : null}

          <div className="mt-2 flex items-center gap-2">
            {playing ? (
              <button
                type="button"
                onClick={stop}
                className="inline-flex h-8 items-center gap-2 rounded-control border border-rule px-3 text-meta text-ink hover:border-rule-strong"
              >
                <Stop size={14} aria-hidden="true" />
                Stop
              </button>
            ) : null}
            <p className="flex-1 text-micro text-ink-faint">Made in your browser: no video, no ads. It stops when you leave the paper.</p>
          </div>
        </div>
      ) : null}
    </>
  )
}
