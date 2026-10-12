'use client'

import Image from 'next/image'
import { useSyncExternalStore } from 'react'

const KEY = 'qs-theme'

/** The theme on the page right now: written on <html> by the script in the layout, before the first paint. */
function read(): 'light' | 'dark' {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
}

const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function apply(theme: 'light' | 'dark') {
  if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
  else document.documentElement.removeAttribute('data-theme')
  for (const listener of listeners) listener()
}

/**
 * The theme the last tap asked for. The page itself changes a moment later (the circle starts on the next frame), so
 * a quick second tap must go by this and not by what the page shows, or it would ask for the same theme again and do
 * nothing.
 */
let asked: 'light' | 'dark' | null = null

function wanted(): 'light' | 'dark' {
  return asked ?? read()
}

/**
 * Changes the theme with the new one growing out of the switch as a circle until it covers the page (the browser's
 * view transition). Browsers without it, and devices set to reduce motion, change at once. A tap during the circle
 * of an earlier one ends that one on the spot and starts its own.
 */
function choose(theme: 'light' | 'dark', from: HTMLElement) {
  asked = theme
  try {
    if (theme === 'dark') localStorage.setItem(KEY, 'dark')
    else localStorage.removeItem(KEY)
  } catch {
    // Private mode or storage switched off: the choice holds until the page is left.
  }

  if (typeof document.startViewTransition !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    apply(theme)
    asked = null
    return
  }

  const box = from.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
  const transition = document.startViewTransition(() => apply(theme))
  transition.ready
    .then(() =>
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 700, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
      ),
    )
    .catch(() => {})
  transition.finished.finally(() => {
    if (asked === theme) asked = null
  })
}

/**
 * Light or dark, one tap. Light is the default; the choice is kept on this device. A switch with one picture on it at
 * a time: the sun behind a cloud by day, the moon over a cloud by night. The picture slides to the other end and
 * changes as the switch turns.
 *
 * What it looks like is decided by the theme on <html>, in CSS, which the script in the layout sets before the first
 * paint. So after a refresh it is drawn in the right position straight away, and only a tap makes it move.
 */
export function ThemeToggle() {
  // Only the label for assistive technology comes from React state: the server draws the light state and the browser
  // swaps in the real one after hydration, which changes no pixel.
  const theme = useSyncExternalStore(subscribe, read, () => 'light' as const)
  const dark = theme === 'dark'
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      onClick={(event) => choose(wanted() === 'dark' ? 'light' : 'dark', event.currentTarget)}
      aria-label="Dark mode"
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      className="relative block h-7 w-14 shrink-0 overflow-hidden rounded-full sm:h-9 sm:w-[4.5rem] bg-[#cfe5fa] ring-1 ring-black/15 transition-colors duration-300 [:root[data-theme=dark]_&]:bg-[#0e1526] [:root[data-theme=dark]_&]:ring-white/15"
    >
      <span
        aria-hidden="true"
        className="absolute top-1 left-[5px] block h-5 w-5 translate-x-0 transition-transform duration-300 ease-out [:root[data-theme=dark]_&]:translate-x-[26px] sm:top-[5px] sm:left-[6px] sm:h-[26px] sm:w-[26px] sm:[:root[data-theme=dark]_&]:translate-x-[34px]"
      >
        <Image
          src="/art/theme-day.webp"
          alt=""
          width={173}
          height={160}
          unoptimized
          loading="eager"
          className="absolute inset-0 h-full w-full object-contain opacity-100 transition-opacity duration-300 [:root[data-theme=dark]_&]:opacity-0"
        />
        <Image
          src="/art/theme-night.webp"
          alt=""
          width={180}
          height={160}
          unoptimized
          loading="eager"
          className="absolute inset-0 h-full w-full object-contain opacity-0 transition-opacity duration-300 [:root[data-theme=dark]_&]:opacity-100"
        />
      </span>
    </button>
  )
}
