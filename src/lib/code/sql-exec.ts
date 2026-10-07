import type { SqlResultLike } from '@/lib/code/grading'

type Rows = { fields?: { name: string }[]; rows?: unknown[] }

/** The part of a PGlite database this needs; the browser runner and the importer both pass one. */
export interface SqlDb {
  exec(sql: string, options?: { rowMode?: 'array' }): Promise<Rows[] | unknown>
  query(sql: string, params: unknown[], options: { rowMode: 'array' }): Promise<{ fields?: { name: string }[]; rows?: unknown[][] }>
  clone(): Promise<SqlDb>
  close(): Promise<void>
}

/**
 * Runs a student's SQL answer the one way the site grades it, in the browser and when tests are built.
 *
 * - Every run gets its own copy of the question's database, cloned from a master that never runs anything,
 *   and thrown away after. Whatever an answer does (DELETE, DROP TABLE, even COMMIT), the next run and the
 *   next test start from the same data. Nothing here ever reaches our server: it all runs in the browser.
 * - The answer may hold several statements (an UPDATE, then a SELECT).
 * - With a `check` query, the question is about what the answer does to the data: the answer runs, then the
 *   check query (say `SELECT * FROM orders ORDER BY id`) on the same copy, and the check query's rows are
 *   what is graded.
 * - Without one, the last statement that returns rows is graded (for a single SELECT, its rows, as before).
 */
export async function runSqlAnswer(master: SqlDb, answer: string, check: string | null): Promise<SqlResultLike> {
  let copy: SqlDb | null = null
  try {
    copy = await master.clone()
    const results = (await copy.exec(answer, { rowMode: 'array' })) as Rows[]
    if (check) {
      const r = await copy.query(check, [], { rowMode: 'array' })
      return { columns: (r.fields ?? []).map((f) => f.name), rows: (r.rows ?? []) as unknown[][] }
    }
    const last = [...(Array.isArray(results) ? results : [])].reverse().find((r) => (r.fields ?? []).length > 0)
    return last ? { columns: (last.fields ?? []).map((f) => f.name), rows: (last.rows ?? []) as unknown[][] } : { columns: [], rows: [] }
  } catch (err) {
    return { columns: [], rows: [], error: err instanceof Error ? err.message : String(err) }
  } finally {
    await copy?.close().catch(() => {})
  }
}
