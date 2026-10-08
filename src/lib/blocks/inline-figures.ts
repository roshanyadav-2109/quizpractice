import type { InlineFigure } from '@/lib/blocks/schema'

/** The URL scheme a placed picture is written with; TextBlockView turns it back into the picture. */
export const FIGURE_SCHEME = 'qsfig:'

/** The watermark's characters (src/lib/watermark.ts). A picture's place is measured as if they were not there. */
const INVISIBLE = new Set(['​', '‌', '⁠'])

/** The number of the picture a URL written by placeInlineFigures stands for, or null. */
export function figureNumber(url: string | undefined | null): number | null {
  if (!url || !url.startsWith(FIGURE_SCHEME)) return null
  const n = Number(url.slice(FIGURE_SCHEME.length))
  return Number.isInteger(n) && n >= 0 ? n : null
}

/**
 * The prose with each of its pictures written in where it belongs, as a Markdown image `![n](qsfig:n)`.
 *
 * `at` counts the characters of the prose as stored. The watermark adds invisible characters when a page is
 * shown to a signed-in student, so places are measured with those taken out, and the pictures go back in
 * among them. A picture is left out — the prose shows as it always has — when its place no longer reads as
 * it did (the prose was edited and the surrounding characters are not found exactly once), when the place is
 * inside $maths$ or `code`, or right after a backslash (which would turn the picture into plain text).
 */
export function placeInlineFigures(
  md: string,
  figures: readonly InlineFigure[] | undefined,
): { md: string; placed: number[] } {
  if (!figures || figures.length === 0) return { md, placed: [] }

  // The prose without the watermark, and where each of its characters sits in the prose as given.
  let clean = ''
  const rawIndex: number[] = []
  for (let i = 0; i < md.length; i += 1) {
    if (INVISIBLE.has(md[i])) continue
    rawIndex.push(i)
    clean += md[i]
  }
  rawIndex.push(md.length)

  // Places inside $maths$ or `code`, where a picture cannot go.
  const blocked: boolean[] = new Array(clean.length + 1).fill(false)
  let math = false
  let code = false
  for (let i = 0; i < clean.length; i += 1) {
    blocked[i] = math || code
    const char = clean[i]
    if (char === '`') code = !code
    else if (char === '$' && clean[i - 1] !== '\\' && !code) math = !math
  }
  blocked[clean.length] = math || code

  const fits = (at: number, figure: InlineFigure) =>
    at >= 0 &&
    at <= clean.length &&
    (figure.before === undefined || clean.slice(at - figure.before.length, at) === figure.before) &&
    (figure.after === undefined || clean.slice(at, at + figure.after.length) === figure.after)

  const places: Array<{ at: number; n: number }> = []
  figures.forEach((figure, n) => {
    let at = figure.at
    if (!fits(at, figure)) {
      // The prose changed: look for the surrounding characters elsewhere, and use them only if they are found once.
      if (!figure.before && !figure.after) return
      const found: number[] = []
      for (let i = 0; i <= clean.length; i += 1) if (fits(i, figure)) found.push(i)
      if (found.length !== 1) return
      at = found[0]
    }
    if (blocked[at] || clean[at - 1] === '\\') return
    places.push({ at, n })
  })
  if (places.length === 0) return { md, placed: [] }
  places.sort((a, b) => a.at - b.at || a.n - b.n)

  let out = ''
  let from = 0
  for (const { at, n } of places) {
    const raw = rawIndex[at]
    out += md.slice(from, raw)
    const figure = figures[n]
    if (figure.space_before && out !== '' && !/\s$/.test(out)) out += ' '
    out += `![${n}](${FIGURE_SCHEME}${n})`
    if (figure.space_after && raw < md.length && !/^\s/.test(md.slice(raw))) out += ' '
    from = raw
  }
  out += md.slice(from)
  return { md: out, placed: places.map((place) => place.n) }
}
