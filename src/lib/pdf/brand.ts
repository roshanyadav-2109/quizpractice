/**
 * What every PYQ paper PDF links to. The Telegram channel is left empty until the owner sends its address: while it
 * is empty the PDF simply leaves the Telegram link out.
 */
export const PDF_LINKS = {
  telegram: '',
  notes: 'https://unknowniitians.com',
  practice: 'https://quizspacee.com',
} as const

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
