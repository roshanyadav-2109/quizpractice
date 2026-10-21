'use client'

import { useBranchChoice } from '@/components/site/branch-choice'

export type BranchWords = Record<string, { label: string; name: string; level: string }>

/**
 * A word of a course's page that names its branch or level ("Electronic Systems", "Foundation Level"). The server writes the
 * course's own branch, which is what search engines read; a visitor who came through another branch that takes the course
 * sees that branch's word instead. Use it wherever a page's body says which programme or level a course belongs to, so a
 * shared course never reads as another branch's.
 */
export function BranchText({ subject, words, field, fallback }: { subject: string; words: BranchWords; field: 'label' | 'name' | 'level'; fallback: string }) {
  const branch = useBranchChoice(subject, Object.keys(words))
  return <>{branch ? words[branch][field] : fallback}</>
}
