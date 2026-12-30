/**
 * Some question text from the papers has its bullet points run into one line:
 * "...satisfy F. ●In I1, all values are distinct.●In I2, many values repeat. Which statement is correct?"
 * This puts each ● on a row of its own, as a list, with the question's closing sentence after the list, wherever the text is shown, so no
 * question has to be corrected one by one. Text without a ● is returned untouched, and so are code fences and lines where a ● sits inside
 * a tag (the older question text writes its URL lists as <u>● address</u>).
 */
const CLOSING = /^(.{8,}?)\s+((?:Which|What|Choose|Select|How many|How much|Find|Identify|Determine|Pick)\b.*)$/

export function rowBullets(md: string): string {
  if (!md.includes('●')) return md
  const out: string[] = []
  let fenced = false
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced
    if (fenced || !line.includes('●') || /<[a-z][^>]*>\s*●/i.test(line)) {
      out.push(line)
      continue
    }
    const [head, ...rest] = line.split('●')
    const items = rest.map((item) => item.trim().replace(/\\+$/, '').trim()).filter(Boolean)
    if (!items.length) {
      out.push(line)
      continue
    }
    let closing = ''
    const split = CLOSING.exec(items[items.length - 1])
    if (split) {
      items[items.length - 1] = split[1].trim()
      closing = split[2].trim()
    }
    if (head.trim()) out.push(head.trim().replace(/\\+$/, '').trim(), '')
    else if (out.length && out[out.length - 1].trim() !== '' && !/^- /.test(out[out.length - 1])) out.push('')
    for (const item of items) out.push(`- ${item}`)
    out.push('')
    if (closing) out.push(closing)
  }
  // Two bullet lines in a row make one list, not two.
  return out
    .join('\n')
    .replace(/^(- .*)\n\n(?=- )/gm, '$1\n')
    // The paper's own line-break mark (a backslash) at the end of the sentence that introduces the list is not shown.
    .replace(/\\\n+(?=- )/g, '\n\n')
}
