'use client'

import { useCallback, useEffect, useRef } from 'react'
import type { SqlResultLike } from '@/lib/code/grading'

/** The part of PGlite this file uses; the module itself loads from the CDN when first needed. */
interface PGliteDb {
  exec(sql: string): Promise<unknown>
  query(sql: string, params: unknown[], options: { rowMode: 'array' }): Promise<{ fields?: { name: string }[]; rows?: unknown[][] }>
  close(): Promise<void>
}

// The bundled package's WASM does not start under Turbopack; the CDN build is self-contained.
const PGLITE_CDN = 'https://cdn.jsdelivr.net/npm/@electric-sql/pglite@0.5.4/dist/index.js'

/**
 * Postgres in the browser for SQL questions. One database per dataset, built once and kept while
 * the question is open; every query runs inside a transaction that is rolled back, so a query that
 * writes leaves nothing behind for the next check.
 */
export function useSqlRunner() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const moduleRef = useRef<any>(null)
  const dbs = useRef(new Map<string, Promise<PGliteDb>>())

  const databaseFor = useCallback((seed: string): Promise<PGliteDb> => {
    const cached = dbs.current.get(seed)
    if (cached) return cached
    const opening = (async () => {
      if (!moduleRef.current) moduleRef.current = await import(/* turbopackIgnore: true */ /* webpackIgnore: true */ PGLITE_CDN)
      const db = new moduleRef.current.PGlite() as PGliteDb
      if (seed) await db.exec(seed)
      return db
    })()
    // A failed start must not stay cached, or every later check fails the same way.
    opening.catch(() => dbs.current.delete(seed))
    dbs.current.set(seed, opening)
    return opening
  }, [])

  useEffect(() => {
    const open = dbs.current
    return () => {
      for (const db of open.values()) void db.then((d) => d.close()).catch(() => {})
      open.clear()
    }
  }, [])

  const run = useCallback(
    async (sql: string, setup: string | null): Promise<SqlResultLike> => {
      let db: PGliteDb
      try {
        db = await databaseFor(setup ?? '')
      } catch (err) {
        return { columns: [], rows: [], error: `Could not start the database. ${err instanceof Error ? err.message : ''}`.trim() }
      }
      try {
        await db.exec('BEGIN')
        // Rows as arrays: two columns with the same name (t.name, m.name) must both survive.
        const res = await db.query(sql, [], { rowMode: 'array' })
        return { columns: (res.fields ?? []).map((f) => f.name), rows: (res.rows ?? []) as unknown[][] }
      } catch (err) {
        return { columns: [], rows: [], error: err instanceof Error ? err.message : String(err) }
      } finally {
        await db.exec('ROLLBACK').catch(() => {})
      }
    },
    [databaseFor],
  )

  /** Start the databases a question needs while the student reads it. */
  const warm = useCallback((seeds: string[]) => {
    for (const seed of seeds) void databaseFor(seed).catch(() => {})
  }, [databaseFor])

  return { run, warm }
}

/** A result set as text, for the test panel. */
export function rowsAsText(r: SqlResultLike): string {
  if (r.error) return r.error
  if (!r.columns.length) return '(no rows)'
  const cell = (v: unknown) => (v === null || v === undefined ? 'NULL' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v))
  return [r.columns.join(' | '), ...r.rows.map((row) => row.map(cell).join(' | '))].join('\n')
}
