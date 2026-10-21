'use client'

import { Breadcrumb, type Crumb } from '@/components/site/Page'
import { useBranchChoice } from '@/components/site/branch-choice'

/**
 * The breadcrumb of a course's page, in the branch the visitor came through. The page is built once for everyone, so what
 * the server writes is the course's own branch; here, in the browser, a visitor who followed a link carrying `?branch=` (or
 * who is moving about the same course after one) sees the breadcrumb of that branch instead. The address, the canonical link
 * and everything else on the page are the same either way.
 */
export function BranchBreadcrumb({ crumbs, alts, subject }: { crumbs: Crumb[]; alts: Record<string, Crumb[]>; subject: string }) {
  const branch = useBranchChoice(subject, Object.keys(alts))
  return <Breadcrumb crumbs={branch ? alts[branch] : crumbs} />
}
