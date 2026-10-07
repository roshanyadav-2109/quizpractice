import type { SqlResultLike } from '@/lib/code/grading'

/** The part of a PGlite database this needs; the browser runner and the importer both pass one. */
export interface SqlDb {
  exec(sql: string, options?: { rowMode?: 'array' }): Promise<{ fields?: { name: string }[]; rows?: unknown[] }[] | unknown>
  query(sql: string, params: unknown[], options: { rowMode: 'array' }): Promise<{ fields?: { name: string }[]; rows?: unknown[][] }>
}

/**
 * An answer's text without its quoted strings and comments, so a word inside a literal ('commit') or a
 * comment is not taken for a command.
 */
function code(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "''")
}

/** Transaction commands would end the transaction the answer runs in, and a COMMIT would keep its changes. */
const TRANSACTION = /\b(begin|commit|rollback|savepoint|start\s+transaction|end\s+transaction)\b/i

/**
 * Runs a student's SQL answer the one way the site grades it, in the browser and when tests are built.
 *
 * - The answer may hold several statements (an UPDATE, then a SELECT).
 * - With a `check` query, the question is about what the answer does to the data: the answer runs, then the
 *   check query (say `SELECT * FROM orders ORDER BY id`), and the check query's rows are what is graded.
 * - Without one, the last statement that returns rows is graded (for a single SELECT, its rows, as before).
 * - Everything runs in a transaction that is always rolled back, so nothing an answer does reaches the next
 *   run; an answer that tries to commit or roll back itself is refused rather than run.
 */
export async function runSqlAnswer(db: SqlDb, answer: string, check: string | null): Promise<SqlResultLike> {
  if (TRANSACTION.test(code(answer))) {
    return { columns: [], rows: [], error: 'Leave out BEGIN, COMMIT and ROLLBACK: your answer already runs inside a transaction.' }
  }
  await db.exec('BEGIN')
  try {
    const results = (await db.exec(answer, { rowMode: 'array' })) as { fields?: { name: string }[]; rows?: unknown[][] }[]
    if (check) {
      const r = await db.query(check, [], { rowMode: 'array' })
      return { columns: (r.fields ?? []).map((f) => f.name), rows: (r.rows ?? []) as unknown[][] }
    }
    const last = [...(Array.isArray(results) ? results : [])].reverse().find((r) => (r.fields ?? []).length > 0)
    return last ? { columns: (last.fields ?? []).map((f) => f.name), rows: (last.rows ?? []) as unknown[][] } : { columns: [], rows: [] }
  } catch (err) {
    return { columns: [], rows: [], error: err instanceof Error ? err.message : String(err) }
  } finally {
    await db.exec('ROLLBACK').catch(() => {})
  }
}
