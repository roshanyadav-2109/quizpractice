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

function choose(theme: 'light' | 'dark') {
  if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
  else document.documentElement.removeAttribute('data-theme')
  try {
    if (theme === 'dark') localStorage.setItem(KEY, 'dark')
    else localStorage.removeItem(KEY)
  } catch {
    // Private mode or storage switched off: the choice holds until the page is left.
  }
  for (const listener of listeners) listener()
}

/**
 * Light or dark, one tap. Light is the default; the choice is kept on this device. A switch with one picture on it at
 * a time: the sun behind a cloud by day, the moon over a cloud by night. The picture slides to the other end and
 * changes as the switch turns.
 */
export function ThemeToggle() {
  // The server cannot know the device's choice, so it draws the light state, and the browser swaps in the real one after hydration.
  const theme = useSyncExternalStore(subscribe, read, () => 'light' as const)
  const dark = theme === 'dark'
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      onClick={() => choose(dark ? 'light' : 'dark')}
      aria-label="Dark mode"
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={`relative block h-9 w-[4.5rem] shrink-0 overflow-hidden rounded-full ring-1 ring-black/15 transition-colors duration-300 ${dark ? 'bg-[#0e1526] ring-white/15' : 'bg-[#cfe5fa]'}`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-[5px] left-[6px] block h-[26px] w-[26px] transition-transform duration-300 ease-out ${dark ? 'translate-x-[34px]' : 'translate-x-0'}`}
      >
        <Image
          src="/art/theme-day.webp"
          alt=""
          width={173}
          height={160}
          unoptimized
          className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-300 ${dark ? 'opacity-0' : 'opacity-100'}`}
        />
        <Image
          src="/art/theme-night.webp"
          alt=""
          width={180}
          height={160}
          unoptimized
          className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-300 ${dark ? 'opacity-100' : 'opacity-0'}`}
        />
      </span>
    </button>
  )
}
