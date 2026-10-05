/**
 * Question text from the OPPE practice site, made to read well as markdown.
 *
 * The text was copied off the exam portal, so its line breaks carry meaning (one function per
 * line, one example per line) and its code examples are often bare text. Left as is, markdown
 * runs those lines together into one paragraph and reads "# a -> b" as a heading.
 */

const SECTION = /^(?:\*\*)?(Examples?|Sample Input|Sample Output|Input Format|Output Format|Constraints|Explanation|Note)(?:\*\*)?:?$/i
const LABEL = /^(?:\*\*)?(Input|Output)(?:\*\*)?:?$/i
const FENCE = /^\s*(```|~~~)/

/** A line that is code, not prose: a prompt, a call, an assignment, a comment, or "x -> y". */
function codeLike(line: string, loose: boolean): boolean {
  const t = line.trim()
  // Indented, tabbed, symbol-only or bracketed lines are code only in a run of several lines;
  // one such line alone is as likely a sentence that starts with a quote.
  return (
    (loose && (/^\s{2,}\S/.test(line) || /\t/.test(line) || !/[A-Za-z]{2}/.test(t) || /^[[\]{}()'"]/.test(t) || (/,$/.test(t) && /^\s/.test(line)))) ||
    /^(>>>|\.\.\.)(\s|$)/.test(t) ||
    /^#\s/.test(t) ||
    /^print\(/.test(t) ||
    /^[A-Za-z_][\w.]*(\[[^\]]*\])?\s*=[^=]/.test(t) ||
    /^[A-Za-z_][\w.]*\(.*\)\s*(#.*)?$/.test(t) ||
    (/^("[^"]*"|'[^']*'|[A-Za-z_][\w.]*\(.*?\)|\[.*?\]|\{.*?\}|-?\d[\d.]*)\s*(->|→|=>)\s*\S/.test(t) && !/:\s+[A-Z]/.test(t))
  )
}

/** "Example f(8) -> True (why) f(10) -> True (why)" as one line, split into one example per line. */
function splitInlineExamples(line: string): string[] | null {
  const m = line.match(/^(Examples?)\s+(([A-Za-z_]\w*)\(.*)$/)
  if (!m || (m[2].match(/->|→/g) ?? []).length < 2) return null
  const calls = m[2].split(new RegExp(`\\s+(?=${m[3]}\\()`))
  return [`### ${m[1]}`, '', '```', ...calls, '```']
}

const fence = (lines: string[]) => ['```', ...lines, '```'].join('\n')

/**
 * Keeps the source's line breaks where they mean something (one item per line), but joins prose
 * that was only wrapped to fit the page. Markdown breaks lists, tables and headings itself.
 */
function prose(source: string[]): string {
  // A line that is only punctuation (the copy broke "…'e'" from its ".") joins the line before.
  const lines: string[] = []
  for (const line of source) {
    if (lines.length && /^\s*[.,;:!?)]+\s*$/.test(line)) lines[lines.length - 1] += line.trim()
    else lines.push(line)
  }
  return lines
    .map((l, i) => {
      const next = lines[i + 1]
      if (next === undefined || /^\s*([-*+]\s|\d+[.)]\s|\||#{1,6}\s)/.test(next) || /^\s*(\||#{1,6}\s)/.test(l)) return l.trim()
      const wrapped = (l.length >= 60 || /,$/.test(l)) && !/:$/.test(l) && /^[A-Za-z][a-z]*[,.]?(\s|$)/.test(next.trim())
      return wrapped ? l.trim() : `${l.trim()}\\`
    })
    .join('\n')
}

export function tidyBody(md: string): string {
  // Paragraphs and fences, so each run of plain lines can be judged as a whole.
  const blocks: { fenced: boolean; lines: string[] }[] = []
  let current: { fenced: boolean; lines: string[] } | null = null
  for (const line of md.replace(/\r\n/g, '\n').split('\n').flatMap((l) => splitInlineExamples(l) ?? [l])) {
    if (current?.fenced) {
      current.lines.push(line)
      if (FENCE.test(line)) current = null
      continue
    }
    if (FENCE.test(line)) {
      current = { fenced: true, lines: [line] }
      blocks.push(current)
      continue
    }
    if (!line.trim()) { current = null; continue }
    if (!current) { current = { fenced: false, lines: [] }; blocks.push(current) }
    current.lines.push(line.replace(/\s+$/, ''))
  }

  const out: string[] = []
  let afterLabel = false
  for (const block of blocks) {
    if (block.fenced) { out.push(block.lines.join('\n')); afterLabel = false; continue }
    let lines = block.lines
    // A leading "Example" or "Input Format" line becomes a heading; "Input" and "Output" a label.
    const head: string[] = []
    while (lines.length) {
      const s = lines[0].trim().match(SECTION)
      const l = lines[0].trim().match(LABEL)
      if (s) head.push(`### ${s[1][0].toUpperCase()}${s[1].slice(1)}`)
      else if (l) head.push(`**${l[1][0].toUpperCase()}${l[1].slice(1).toLowerCase()}**`)
      else break
      lines = lines.slice(1)
    }
    if (head.length) {
      // A label with nothing under it (the copy lost the sample) is dropped.
      if (afterLabel) {
        const prev = out.pop()!.replace(/(\n\n)?\*\*(Input|Output)\*\*$/, '')
        if (prev) out.push(prev)
      }
      out.push(head.join('\n\n'))
      afterLabel = head[head.length - 1].startsWith('**')
      if (!lines.length) continue
    }
    // What follows an "Input" or "Output" label is sample data, whatever it looks like.
    if (afterLabel) { out.push(fence(lines)); afterLabel = false; continue }

    if (lines.some((l) => /^\s*>>>/.test(l)) || lines.every((l) => codeLike(l, lines.length > 1))) {
      out.push(fence(lines))
      continue
    }

    // A short line on its own that names an example ("Moving Average Example") is a heading too.
    if (lines.length === 1 && /^[A-Z][\w ]{0,40}Examples?$/.test(lines[0].trim())) { out.push(`### ${lines[0].trim()}`); continue }

    // Prose with code inside it ("Eg." and then a few lines of code): each run of two or more
    // code lines becomes a code block, the rest stays prose.
    let run: string[] = [], code: boolean | null = null
    const flush = () => { if (run.length) out.push(code ? fence(run) : prose(run)); run = [] }
    for (const [i, l] of lines.entries()) {
      const isCode = codeLike(l, true) && ((i > 0 && codeLike(lines[i - 1], true)) || (i + 1 < lines.length && codeLike(lines[i + 1], true)))
      if (isCode !== code) { flush(); code = isCode }
      run.push(l)
    }
    flush()
  }
  // The copy dropped backslashes in prose: "backslashes ()" was "backslashes (\)".
  return out.join('\n\n').replace(/backslashes \(\)/g, 'backslashes (`\\`)') + '\n'
}
