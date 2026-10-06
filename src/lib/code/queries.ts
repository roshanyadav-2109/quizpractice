import 'server-only'
import { unstable_cache } from 'next/cache'
import { contentClient } from '@/lib/supabase/content'
import { TAG } from '@/lib/cache'
import type { CodeLanguage, CodeSection, CodeSpec } from '@/lib/code/types'

interface SpecRow {
  question_id: string
  title: string
  language: CodeLanguage
  starter_code: string | null
  harness: string | null
  database_key: string | null
  setup_sql: string | null
  ordered: boolean
  input_labels: string[] | null
  section: string | null
  time_limit_ms: number
  database: { label: string; tables: CodeSpec['tables'] } | null
}

interface TestRow {
  question_id: string
  position: number
  hidden: boolean
  stdin: string
  expected: string | null
  expected_hash: string
  setup_sql: string | null
  files: Record<string, string> | null
  argv: string[] | null
  output_files: string[] | null
}

/**
 * How to run and check a set's programming questions. Read on the server (none of it is readable
 * with the public key) and cached with the set. A hidden test reaches the page as its input and a
 * digest of its answer; its expected output is stored as null and never exists in the page.
 */
export function getCodeSpecs(setId: string, questionIds: string[]): Promise<Record<string, CodeSpec>> {
  if (!questionIds.length) return Promise.resolve({})
  return unstable_cache(
    async (ids: string[]) => {
      const db = contentClient()
      const [{ data: specs, error: specError }, { data: tests, error: testError }] = await Promise.all([
        db
          .from('code_specs')
          .select('question_id, title, language, starter_code, harness, database_key, setup_sql, ordered, input_labels, section, time_limit_ms, database:code_databases(label, tables)')
          .in('question_id', ids)
          .returns<SpecRow[]>(),
        db
          .from('code_tests')
          .select('question_id, position, hidden, stdin, expected, expected_hash, setup_sql, files, argv, output_files')
          .in('question_id', ids)
          .order('position')
          .returns<TestRow[]>(),
      ])
      if (specError) throw new Error(`code_specs failed — ${specError.message}`)
      if (testError) throw new Error(`code_tests failed — ${testError.message}`)

      const out: Record<string, CodeSpec> = {}
      for (const s of specs ?? []) {
        out[s.question_id] = {
          questionId: s.question_id,
          title: s.title,
          language: s.language,
          starterCode: s.starter_code,
          harness: s.harness,
          setupSql: s.setup_sql,
          databaseKey: s.database_key,
          databaseLabel: s.database?.label ?? null,
          tables: s.database?.tables ?? [],
          ordered: s.ordered,
          inputLabels: s.input_labels,
          section: s.section,
          timeLimitMs: s.time_limit_ms,
          tests: (tests ?? [])
            .filter((t) => t.question_id === s.question_id)
            .map((t) => ({
              position: t.position,
              hidden: t.hidden,
              // The browser needs a hidden test's input to run it; only its answer stays back.
              stdin: t.stdin,
              expected: t.hidden ? null : t.expected,
              expectedHash: t.expected_hash,
              setupSql: t.setup_sql,
              files: t.files,
              argv: t.argv,
              outputFiles: t.output_files,
            })),
        }
      }
      return out
    },
    ['code-specs', setId],
    { tags: [TAG.catalogue, TAG.set(setId)], revalidate: 24 * 60 * 60 },
  )(questionIds)
}

/**
 * Only the title and section of each coding question: what a signed-out visitor's question list shows for the
 * questions still locked, with nothing that helps answer them. Cached with the set.
 */
export function getCodeTitles(setId: string, questionIds: string[]): Promise<Record<string, { title: string | null; section: string | null }>> {
  if (!questionIds.length) return Promise.resolve({})
  return unstable_cache(
    async (ids: string[]) => {
      const { data, error } = await contentClient()
        .from('code_specs')
        .select('question_id, title, section')
        .in('question_id', ids)
        .returns<{ question_id: string; title: string | null; section: string | null }[]>()
      if (error) throw new Error(`code_specs failed — ${error.message}`)
      return Object.fromEntries((data ?? []).map((s) => [s.question_id, { title: s.title, section: s.section }]))
    },
    ['code-titles', setId],
    { tags: [TAG.catalogue, TAG.set(setId)], revalidate: 24 * 60 * 60 },
  )(questionIds)
}

/** A set's OPPE sections and their rules, in order. Cached with the set. */
export function getCodeSections(setId: string): Promise<CodeSection[]> {
  return unstable_cache(
    async () => {
      const { data, error } = await contentClient()
        .from('code_sections')
        .select('name, best_of, note')
        .eq('set_id', setId)
        .order('position')
        .returns<{ name: string; best_of: number | null; note: string | null }[]>()
      if (error) throw new Error(`code_sections failed — ${error.message}`)
      return (data ?? []).map((s) => ({ name: s.name, bestOf: s.best_of, note: s.note }))
    },
    ['code-sections', setId],
    { tags: [TAG.catalogue, TAG.set(setId)], revalidate: 24 * 60 * 60 },
  )()
}

/** "Best of" groups for marking: each ruled section's questions, found by their spec's section. */
export function bestOfGroups(sections: CodeSection[], specs: Record<string, CodeSpec>): { questionIds: string[]; bestOf: number }[] {
  return sections
    .filter((s) => s.bestOf)
    .map((s) => ({ questionIds: Object.values(specs).filter((spec) => spec.section === s.name).map((spec) => spec.questionId), bestOf: s.bestOf! }))
}
