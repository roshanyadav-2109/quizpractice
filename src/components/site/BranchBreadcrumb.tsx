'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { Breadcrumb, type Crumb } from '@/components/site/Page'

/**
 * The breadcrumb of a course's page, in the branch the visitor came through. The page is built once for everyone, so what
 * the server writes is the course's own branch; here, in the browser, a visitor who followed a link carrying `?branch=` (or
 * who is moving about the same course after one) sees the breadcrumb of that branch instead. The address, the canonical link
 * and everything else on the page are the same either way.
 */
function branchOf(subject: string, known: string[]): string | null {
  try {
    const asked = new URLSearchParams(window.location.search).get('branch')
    if (asked) return known.includes(asked) ? asked : null
    // Moving about the same course after arriving through a branch: remembered for this tab, and only when the visitor is
    // coming from a page of this site.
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

export function BranchBreadcrumb({ crumbs, alts, subject }: { crumbs: Crumb[]; alts: Record<string, Crumb[]>; subject: string }) {
  const known = Object.keys(alts)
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
  return <Breadcrumb crumbs={branch ? alts[branch] : crumbs} />
}
