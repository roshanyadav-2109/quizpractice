'use client'

import { useEffect, useId, useState } from 'react'
import { MusicNotes, Stop, X } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'
import { STATIONS } from '@/lib/music/stations'
import { embedUrl, parseMusicLink, type MusicSource } from '@/lib/music/youtube'

/**
 * Optional study music for the practice screens: a button in the header opens a small player.
 *
 *  - Off until pressed. Nothing from YouTube loads, and nothing plays, until the student picks a station or
 *    pastes a link, so a page costs nothing for someone who does not want music.
 *  - The player is YouTube's own embed, shown at a size YouTube allows (never hidden, never under 200 px tall).
 *    The music, its licences and any ads are YouTube's. A student can play one of the stations or paste a YouTube
 *    video or playlist link of their own; only a validated YouTube id is ever put in the player's address.
 *  - Closing the panel stops the music. "Dock" moves the same player to the corner of the screen, without
 *    reloading it, so it keeps playing beside the question.
 *  - The last choice is remembered on this device; whether it is open is not.
 */

const KEY = 'qs-focus-music'
const CUSTOM = 'custom'

interface Prefs {
  /** A station id, or CUSTOM. */
  choice: string
  /** The last link pasted. */
  link: string
  dock: 'top' | 'corner'
}

const DEFAULTS: Prefs = { choice: STATIONS[0].id, link: '', dock: 'top' }

function readPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null
    if (!saved) return DEFAULTS
    const known = saved.choice === CUSTOM || STATIONS.some((station) => station.id === saved.choice)
    return {
      choice: known && saved.choice ? saved.choice : DEFAULTS.choice,
      link: typeof saved.link === 'string' ? saved.link.slice(0, 300) : '',
      dock: saved.dock === 'corner' ? 'corner' : 'top',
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

export function FocusMusic() {
  const panelId = useId()
  const [open, setOpen] = useState(false)
  // The saved choice is read on the client only. Nothing drawn while the panel is closed depends on it, so the
  // server's markup and the first client render still agree.
  const [prefs, setPrefs] = useState<Prefs>(() => (typeof window === 'undefined' ? DEFAULTS : readPrefs()))
  /** What is playing now; null until the student presses a station or Play. */
  const [playing, setPlaying] = useState<{ choice: string; source: MusicSource } | null>(null)
  const [draft, setDraft] = useState(() => (typeof window === 'undefined' ? '' : readPrefs().link))
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  function update(next: Partial<Prefs>) {
    const merged = { ...prefs, ...next }
    setPrefs(merged)
    writePrefs(merged)
  }

  function close() {
    setOpen(false)
    setPlaying(null) // removing the player is what stops the music
    setProblem(null)
  }

  function playStation(id: string) {
    const station = STATIONS.find((entry) => entry.id === id)
    if (!station) return
    update({ choice: id })
    setProblem(null)
    setPlaying({ choice: id, source: station.source })
  }

  function playLink() {
    const source = parseMusicLink(draft)
    if (!source) {
      setProblem('That is not a YouTube video or playlist link. Copy the address from the YouTube page and paste it here.')
      return
    }
    setProblem(null)
    update({ choice: CUSTOM, link: draft.trim() })
    setPlaying({ choice: CUSTOM, source })
  }

  const docked = prefs.dock === 'corner'
  const lastStation = STATIONS.find((station) => station.id === prefs.choice)

  return (
    <>
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-controls={panelId}
        title="Study music"
        className={`relative flex h-10 shrink-0 items-center justify-center gap-2 rounded-control px-2.5 text-ui text-ink transition-colors hover:bg-surface-2 sm:px-3 ${open ? 'bg-surface-2' : ''}`}
      >
        <MusicNotes size={20} aria-hidden="true" />
        <span className="hidden lg:inline">Music</span>
        {playing ? <span aria-hidden="true" className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-correct" /> : null}
        <span className="sr-only">{open ? 'Close and stop the study music' : 'Open the study music player'}</span>
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Study music"
          className={`fixed z-40 w-[min(23rem,calc(100vw-1.5rem))] rounded-card border border-rule bg-surface p-3 ${
            docked ? 'right-3 bottom-3' : 'top-[4.25rem] right-3'
          }`}
        >
          <div className="flex items-center gap-2">
            <p className="flex-1 text-ui font-medium text-ink">Study music</p>
            <button
              type="button"
              onClick={() => update({ dock: docked ? 'top' : 'corner' })}
              className="rounded-control px-2 py-1 text-meta text-ink-muted hover:bg-surface-2 hover:text-ink"
            >
              {docked ? 'Move up' : 'Dock in corner'}
            </button>
            <button
              type="button"
              onClick={close}
              aria-label="Stop the music and close"
              title="Stop and close"
              className="flex h-8 w-8 items-center justify-center rounded-control text-ink-muted hover:bg-surface-2 hover:text-ink"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          {playing ? (
            <div className="mt-3 overflow-hidden rounded-control bg-ink">
              {/* Keyed by what is playing: choosing another station loads it; docking only moves this box. */}
              <iframe
                key={`${playing.source.kind}:${playing.source.id}`}
                src={embedUrl(playing.source)}
                title="Study music player"
                width="100%"
                height="200"
                loading="lazy"
                allow="autoplay; encrypted-media; picture-in-picture"
                referrerPolicy="strict-origin-when-cross-origin"
                className="block h-[200px] w-full border-0"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => (prefs.choice === CUSTOM && parseMusicLink(prefs.link) ? playLink() : playStation(lastStation?.id ?? STATIONS[0].id))}
              className={`${buttonClass('primary', 'md')} mt-3 w-full`}
            >
              <MusicNotes size={16} aria-hidden="true" />
              {prefs.choice === CUSTOM && prefs.link ? 'Play your link' : `Play ${lastStation?.name ?? 'music'}`}
            </button>
          )}

          <p className="mt-3 text-micro text-ink-faint">Stations</p>
          <ul className="mt-1 flex flex-col">
            {STATIONS.map((station) => {
              const on = playing?.choice === station.id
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
              Or your own: a YouTube video or playlist link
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
            {problem ? (
              <p role="alert" className="mt-1.5 text-micro text-incorrect">
                {problem}
              </p>
            ) : null}
          </form>

          <p className="mt-3 text-micro text-ink-faint">
            Plays through YouTube, so its ads can appear. If a station stays blank, pick another. Press the cross to stop.
          </p>
          {playing ? (
            <button type="button" onClick={() => setPlaying(null)} className={`${buttonClass('ghost', 'sm')} mt-2`}>
              <Stop size={14} aria-hidden="true" />
              Stop the music
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
