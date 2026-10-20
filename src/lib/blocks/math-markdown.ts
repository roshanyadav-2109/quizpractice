/**
 * Older imports escaped every Markdown punctuation character, including the
 * dollar signs used for inline maths. Restore only balanced escaped math
 * delimiters; ordinary escaped dollar signs (for example, prices) stay text.
 */
export function restoreEscapedInlineMath(markdown: string): string {
  // Imports have existed with both delimiters escaped, only the opening
  // delimiter escaped, and only the closing delimiter escaped. Treat all
  // three forms alike, but require a math-shaped payload so prices such as
  // `\$25` are left alone.
  return markdown.replace(/(?:\\\$|\$)((?:\\\\.|[^$])*?)(?:\\\$|\$)/g, (match, source: string) => {
    if (!match.startsWith('\\$') && !match.endsWith('\\$')) return match
    if (!/[\\^_=]|\\[a-zA-Z]+/.test(source)) return match

    // The old importer also escaped backslashes. Inside a math span those
    // escapes belong to LaTeX commands, so put the command slash back.
    return `$${source.replace(/\\\\/g, '\\')}$`
  })
}
