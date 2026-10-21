'use client'

import { useEffect, useSyncExternalStore } from 'react'

/**
 * The branch a visitor came through to a course two branches both take: `?branch=` on the address, or, moving about the same
 * course afterwards, what this tab remembered. Null means the course's own branch, which is what the server wrote.
 */
function branchOf(subject: string, known: string[]): string | null {
  try {
    const asked = new URLSearchParams(window.location.search).get('branch')
    if (asked) return known.includes(asked) ? asked : null
    if (document.referrer && new URL(document.referrer).origin === window.location.origin) {
      const held = window.sessionStorage.getItem(`qs:branch:${subject}`)
      return held && known.includes(held) ? held : null
    }
  } catch {
    // Storage or the address unreadable: the page's own branch.
  }
  return null
}

const subscribe = () => () => {}

export function useBranchChoice(subject: string, known: string[]): string | null {
  const branch = useSyncExternalStore(
    subscribe,
    () => branchOf(subject, known),
    () => null,
  )
  useEffect(() => {
    try {
      const asked = new URLSearchParams(window.location.search).get('branch')
      if (asked && known.includes(asked)) window.sessionStorage.setItem(`qs:branch:${subject}`, asked)
    } catch {
      // Not remembered; the next page of the course shows the page's own branch.
    }
  }, [subject, known])
  return branch
}
