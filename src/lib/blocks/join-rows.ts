/**
 * Question text from the papers keeps a hard line break (a backslash at the end of a line) wherever the printed
 * line ended, and wherever an equation was lifted out of a sentence. Left alone, a sentence like
 * "If / , then the RMS value of / will be twice that of ." shows as three short rows, each one stopping
 * before the row is full.
 *
 * This joins a break that falls in the middle of a sentence (the line before has no closing punctuation and the
 * line after carries on in lower case or with a comma or full stop) and leaves every other break as it is:
 * headings, separate statements, list lines, tables, code and anything that looks like code.
 */
const BREAK = '\\\n'

/** A line that looks like code or output rather than prose: joining it into its neighbour would wreck it. */
function codeLike(line: string): boolean {
  return /[=;{}<>]|\/\/|^\s*[#@]|\\#|\\~|\$\$/.test(line)
}

export function joinBrokenRows(md: string): string {
  if (!md.includes(BREAK)) return md
  const parts = md.split(BREAK)
  let out = parts[0]
  let fenced = (parts[0].match(/```/g)?.length ?? 0) % 2 === 1
  for (let i = 1; i < parts.length; i++) {
    const prev = out.replace(/[ \t]+$/, '')
    const next = parts[i].replace(/^[ \t]+/, '')
    const lastLine = prev.slice(prev.lastIndexOf('\n') + 1)
    const joins =
      !fenced &&
      prev.length > 0 &&
      next.length > 0 &&
      /[A-Za-z,]$/.test(prev) && // the line before stops mid-sentence: no closing punctuation, no number
      /^[a-z,.;)]/.test(next) && // the line after carries on
      !codeLike(lastLine) &&
      !codeLike(next.split('\n')[0]) &&
      !/^\s*(?:[-*+]|\d+[.)])\s/.test(lastLine) // not the end of a list line
    out = joins ? `${prev} ${next}` : `${out}${BREAK}${parts[i]}`
    if ((parts[i].match(/```/g)?.length ?? 0) % 2 === 1) fenced = !fenced
  }
  return out
}
