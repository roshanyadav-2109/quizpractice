/**
 * Older imports escaped every Markdown punctuation character, including the
 * dollar signs used for inline maths. Restore only balanced escaped math
 * delimiters; ordinary escaped dollar signs (for example, prices) stay text.
 */
export function restoreEscapedInlineMath(markdown: string): string {
  return markdown.replace(/\\\$((?:\\\\.|[^$])*?)\\\$/g, (_match, source: string) => {
    // The old importer also escaped backslashes. Inside a math span those
    // escapes belong to LaTeX commands, so put the command slash back.
    return `$${source.replace(/\\\\/g, '\\')}$`
  })
}
