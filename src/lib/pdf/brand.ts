/**
 * What every PYQ paper PDF links to. Always the live site, never the address the PDF happened to be drawn on, so a
 * copy made anywhere opens quizspacee.com. The channel links are chosen per paper in admin (src/lib/pdf/links.ts).
 */
export const PDF_LINKS = {
  notes: 'https://unknowniitians.com',
  practice: 'https://quizspacee.com',
} as const

/** The channels in the header of every page after the first, in this order. */
export const PDF_HEADER_SOCIALS: { network: 'telegram' | 'instagram' | 'whatsapp' | 'youtube' }[] = (['telegram', 'instagram', 'whatsapp', 'youtube'] as const).map((network) => ({
  network,
}))

/**
 * An email partly hidden, for the PDF's "Downloaded by" line: enough for the owner of the copy to recognise it and
 * for the admin to match it to the download log, not enough to write to someone from a shared file.
 * "rohan.kumar@gmail.com" → "ro•••••••r@gmail.com".
 */
export function redactEmail(email: string | null | undefined): string {
  if (!email || !email.includes('@')) return 'a Quiz Space account'
  const at = email.lastIndexOf('@')
  const name = email.slice(0, at)
  const domain = email.slice(at + 1)
  if (name.length <= 2) return `${name[0] ?? ''}•@${domain}`
  if (name.length <= 4) return `${name.slice(0, 2)}${'•'.repeat(name.length - 2)}@${domain}`
  return `${name.slice(0, 2)}${'•'.repeat(Math.min(8, name.length - 3))}${name.slice(-1)}@${domain}`
}

/** Exam types whose papers get no PDF: OPPE papers are run as code, not read. */
export function isPdfExam(examSlug: string): boolean {
  return !/oppe/i.test(examSlug) && examSlug !== 'important-questions'
}
