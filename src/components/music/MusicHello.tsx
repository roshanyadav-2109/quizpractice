'use client'

import { useEffect, useRef } from 'react'

/** Shown once per tab: the first time the panel opens. */
export const HELLO_KEY = 'qs-music-hello'

/*
  The timeline (all in music.css), in seconds from when the greeting appears:

    0     "music" starts writing itself in one white line on black, about 2.7 s
    2.75  the dot of the i pops in, round
    3.4   the dot becomes a window onto the music panel; the camera draws back a touch, then rushes into it, and the
          window opens until the panel fills the screen
    4.3   gone
*/
export const HELLO_MS = 4300

/**
 * "music" in one continuous running line, as a pen would write it: the lead-in, m, u, s, i and c joined. Drawn by hand
 * on a 280 by 130 grid, baseline at 100.
 */
const WORD =
  'M 14 100 C 24 98 34 70 40 50 C 42 66 43 86 44 100 C 46 70 54 50 60 50 C 68 50 70 66 70 100 ' +
  'C 72 70 80 50 86 50 C 94 50 96 66 96 92 C 96 100 102 102 108 96 ' +
  'C 112 88 112 64 114 52 C 112 80 116 100 126 100 C 136 100 140 76 141 52 C 140 70 140 92 144 98 ' +
  'C 148 102 156 96 160 88 C 164 76 168 62 172 50 C 178 62 186 74 184 88 C 182 100 166 102 160 96 ' +
  'C 166 102 182 100 192 94 C 196 80 198 64 200 56 C 199 74 200 94 206 98 C 212 102 220 94 226 84 ' +
  'C 232 66 244 52 252 54 C 256 55 254 62 250 60 C 238 54 226 70 228 86 C 230 100 246 102 266 90'
/** The dot of the i, which the camera rushes into. Keep its centre in step with .qm-hello-word in music.css. */
const DOT = { x: 201, y: 36, r: 3.2 }

/**
 * The first time the study music opens in a tab, a greeting in the manner of a phone's "hello": "music" writes itself
 * in one white line on black and the dot of its i pops in; the dot then becomes a window onto the panel, and the camera
 * rushes into it until the panel fills the screen. A tap skips it. Not shown where the device asks for less motion.
 */
export function MusicHello({ onDone }: { onDone: () => void }) {
  const cover = useRef<HTMLDivElement>(null)
  const word = useRef<SVGSVGElement>(null)

  // Timed once, from when it appears: the panel redraws often while music plays.
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })
  useEffect(() => {
    const timer = window.setTimeout(() => done.current(), HELLO_MS)
    return () => window.clearTimeout(timer)
  }, [])

  // Where the window opens: the dot's centre and size, for the hole cut in the black (music.css).
  useEffect(() => {
    const element = cover.current
    const box = element?.getBoundingClientRect()
    const at = word.current?.getBoundingClientRect()
    if (!element || !box || !at) return
    element.style.setProperty('--qm-dot-x', `${at.left + (DOT.x / 280) * at.width - box.left}px`)
    element.style.setProperty('--qm-dot-y', `${at.top + ((DOT.y - 20) / 100) * at.height - box.top}px`)
    element.style.setProperty('--qm-dot-r', `${(DOT.r / 280) * at.width}px`)
  }, [])

  return (
    <div ref={cover} className="qm-hello" onClick={onDone} aria-hidden="true">
      <svg ref={word} className="qm-hello-word" viewBox="0 20 280 100" fill="none">
        <path className="qm-hello-line" d={WORD} pathLength={1} />
        <circle className="qm-hello-dot" cx={DOT.x} cy={DOT.y} r={DOT.r} />
      </svg>
    </div>
  )
}
