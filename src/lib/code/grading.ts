/**
 * How a student's output is judged against a test, the same rules as the OPPE practice site.
 * Pure functions: the import script uses them to make the digests, the browser to check.
 */

/** Unify newlines, drop trailing spaces on each line and trailing blank lines. */
export function normalizeOutput(s: string): string {
  return s
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n+$/, '')
}

/**
 * What a program-with-files test judges: what it printed, then each file it had to write, under
 * a "--- name ---" line. A file it did not write reads "(not created)". The import builds the
 * expected answer the same way.
 */
export function withOutputFiles(stdout: string, names: string[] | null | undefined, files: Record<string, string | null> | undefined): string {
  if (!names?.length) return stdout
  const parts = normalizeOutput(stdout) ? [normalizeOutput(stdout)] : []
  for (const name of names) parts.push(`--- ${name} ---`, normalizeOutput(files?.[name] ?? '(not created)'))
  return parts.join('\n')
}

export interface SqlResultLike {
  columns: string[]
  rows: unknown[][]
  error?: string
}

/** One cell in a fixed form, so 1 and "1" (or a Date and its ISO text) match. */
function cellKey(v: unknown): string {
  if (v === null || v === undefined) return '\u0000null'
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

const rowKey = (row: unknown[]) => row.map(cellKey).join('\u0001')

/**
 * The rows of a result in one string, ready to be hashed. Column names are left out (a question
 * asks for data, not names), the column count stays in. Rows are sorted unless the question's
 * reference sorts them, because SQL promises no order otherwise.
 */
export function canonicalRows(result: SqlResultLike, ordered: boolean): string {
  const keys = result.rows.map(rowKey)
  if (!ordered) keys.sort()
  return `${result.columns.length}\u0002${keys.join('\u0003')}`
}

/** Does the reference query ask for an order? String literals are blanked first. */
export function isOrderSensitive(referenceSql: string | null): boolean {
  if (!referenceSql) return false
  const withoutLiterals = referenceSql.replace(/'(?:[^']|'')*'/g, "''").replace(/"(?:[^"]|"")*"/g, '""')
  return /\border\s+by\b/i.test(withoutLiterals)
}

/** SHA-256 in hex, in the browser or in Node. */
export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The digest stored for a program's expected output. */
export function outputDigest(output: string): Promise<string> {
  return sha256Hex(normalizeOutput(output))
}

/** The digest stored for a query's expected rows. */
export function rowsDigest(result: SqlResultLike, ordered: boolean): Promise<string> {
  return sha256Hex(canonicalRows(result, ordered))
}
