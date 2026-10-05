/**
 * Import OPPE papers (Python OPPE 1 past papers and mocks, the DBMS OPPE paper) from the
 * OPPE practice site's content files into Quiz Space.
 *
 *   npx tsx scripts/oppe/import-oppe.mts <folder with the JSON files>            # check only
 *   npx tsx scripts/oppe/import-oppe.mts <folder with the JSON files> --commit   # write
 *
 * Papers are written as drafts: nothing shows on the site until a paper is published.
 * Hidden tests keep only a digest of their answer. For SQL the answer rows are worked out here,
 * by running the reference query on the test's dataset in a local Postgres (PGlite), so the
 * reference query itself never reaches the browser.
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { normalizeOutput, outputDigest, rowsDigest, isOrderSensitive, withOutputFiles, type SqlResultLike } from '../../src/lib/code/grading'
import { tidyBody } from './tidy-body.mjs'

const [folder, ...flags] = process.argv.slice(2)
if (!folder) throw new Error('Pass the folder that holds oppe1-pyq-papers.json and the others.')
const COMMIT = flags.includes('--commit')
const read = (name: string) => JSON.parse(readFileSync(join(folder, name), 'utf8'))

// ---------------------------------------------------------------------------------------------
// The content, in one shape.
// ---------------------------------------------------------------------------------------------
interface SrcTest {
  stdin?: string; expected?: string; hidden?: boolean; setup?: string; files?: Record<string, string>; argv?: string[]
  /** For programs that write files: which files to judge, and what each should hold. */
  output_files?: string[]; expected_files?: Record<string, string>
}
interface SrcQuestion {
  title: string; body_md: string; solution_md?: string; difficulty?: string; marks?: number; section?: string
  language: 'python' | 'sql' | 'python-pg'; starter_code?: string; harness?: string; input_labels?: string[]
  db?: string; reference_sql?: string; ordered?: boolean; tests: SrcTest[]
}
/**
 * exam: OPPE 1 or OPPE 2 (the site keeps no plain OPPE). Python's papers here are all OPPE 1
 * (past papers and mocks); a course that sits a single OPPE, like DBMS, files it as OPPE 1.
 */
interface SrcPaper { key: string; subject: string; exam: 'oppe-1' | 'oppe-2'; title: string; durationMinutes: number; sections: { name: string; best_of: number | null; note: string | null }[]; questions: SrcQuestion[] }

const papers: SrcPaper[] = []
const pythonPaper = (key: string, title: string, seconds: number, qs: Omit<SrcQuestion, 'language'>[]): SrcPaper => ({
  key, subject: 'python', exam: 'oppe-1', title, durationMinutes: Math.round(seconds / 60), sections: [],
  questions: qs.map((q) => ({ ...q, language: 'python' as const })),
})
const setLabel = (t: string) => t.replace(/^PYQ\s*-\s*/i, '').trim()

for (const p of read('oppe1-pyq-papers.json')) papers.push(pythonPaper(`py-${p.slug}`, `OPPE 1, ${setLabel(p.title)}`, p.duration_seconds, p.questions))
for (const p of read('oppe1-pyq-2025-sets.json')) papers.push(pythonPaper(`py-${p.slug}`, `OPPE 1, ${setLabel(p.title)}`, p.duration_seconds, p.questions))
for (const p of read('oppe-mock-sets.json')) papers.push(pythonPaper(`py-${p.slug}`, p.title.replace(/^OPPE Mock/i, 'OPPE 1 Mock'), p.duration_seconds, p.questions))
papers.push(pythonPaper('py-week7-mock', 'OPPE 1 Mock, Week 7', 5400, read('week7-oppe-mock.json')))

const dbms = read('dbms-oppe-paper.json')
const databases: { key: string; label: string; blurb: string; tables: unknown; ddl: string; seed: string }[] = read('dbms-databases.json').databases
const setupFor = (key?: string) => {
  const d = databases.find((x) => x.key === key)
  return d ? `${d.ddl.trim()}\n\n${d.seed.trim()}\n` : null
}
papers.push({
  key: `dbms-${dbms.slug}`,
  subject: 'dbms',
  exam: 'oppe-1',
  title: `DBMS OPPE, ${dbms.title.replace(/^.*?(Jan|May|Sep)/i, '$1')}`,
  durationMinutes: Math.round(dbms.durationSeconds / 60),
  sections: dbms.sections.map((s: { name: string; bestOf: number | null; note: string | null }) => ({ name: s.name, best_of: s.bestOf, note: s.note })),
  questions: dbms.questions.map((q: SrcQuestion & { kind: string }) => ({
    ...q,
    language: q.kind === 'sql' ? 'sql' : 'python-pg',
    ordered: q.kind === 'sql' ? (q.ordered ?? isOrderSensitive(q.reference_sql ?? null)) : false,
  })),
})

// ---------------------------------------------------------------------------------------------
// Tests: digests, and for SQL the expected rows.
// ---------------------------------------------------------------------------------------------
const pg = new Map<string, PGlite>()
async function query(sql: string, setup: string): Promise<SqlResultLike> {
  let db = pg.get(setup)
  if (!db) { db = new PGlite(); await db.exec(setup); pg.set(setup, db) }
  try {
    await db.exec('BEGIN')
    const r = await db.query(sql, [], { rowMode: 'array' })
    return { columns: r.fields.map((f) => f.name), rows: r.rows as unknown[][] }
  } catch (e) {
    return { columns: [], rows: [], error: String(e) }
  } finally {
    await db.exec('ROLLBACK').catch(() => {})
  }
}
const asText = (r: SqlResultLike) => (r.columns.length ? [r.columns.join(' | '), ...r.rows.map((row) => row.map((v) => (v === null ? 'NULL' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v))).join(' | '))].join('\n') : '(no rows)')

interface OutTest { position: number; hidden: boolean; stdin: string; expected: string | null; expected_hash: string; setup_sql: string | null; files: Record<string, string> | null; argv: string[] | null; output_files: string[] | null }
const problems: string[] = []

async function buildTests(q: SrcQuestion, where: string): Promise<OutTest[]> {
  const out: OutTest[] = []
  for (const [i, t] of q.tests.entries()) {
    const hidden = Boolean(t.hidden)
    let expected = t.expected ?? ''
    let hash: string
    if (q.language === 'sql') {
      const setup = t.setup ?? setupFor(q.db)
      if (!setup || !q.reference_sql) { problems.push(`${where} test ${i + 1}: no dataset or reference query`); continue }
      const r = await query(q.reference_sql, setup)
      if (r.error) { problems.push(`${where} test ${i + 1}: reference query failed: ${r.error}`); continue }
      expected = asText(r)
      hash = await rowsDigest(r, q.ordered ?? false)
    } else {
      if (!t.expected && t.expected !== '' && !t.output_files?.length) { problems.push(`${where} test ${i + 1}: no expected output`); continue }
      expected = withOutputFiles(expected, t.output_files, t.expected_files)
      hash = await outputDigest(expected)
    }
    out.push({
      position: i + 1, hidden, stdin: t.stdin ?? '', expected: hidden ? null : normalizeOutput(expected), expected_hash: hash,
      setup_sql: q.language === 'sql' ? (t.setup ?? null) : null, files: t.files ?? null, argv: t.argv ?? null, output_files: t.output_files ?? null,
    })
  }
  if (!out.some((t) => !t.hidden)) problems.push(`${where}: no visible test, so Run would show nothing`)
  return out
}

// ---------------------------------------------------------------------------------------------
// Supabase, through the REST API with the service key.
// ---------------------------------------------------------------------------------------------
const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]))
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, KEY = env.SUPABASE_SERVICE_ROLE_KEY
async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers ?? {}) } })
  const body = await r.text()
  if (!r.ok) throw new Error(`${init.method ?? 'GET'} ${path.split('?')[0]} ${r.status}: ${body.slice(0, 300)}`)
  return body ? JSON.parse(body) : null
}
const insert = (table: string, rows: unknown) => rest(table, { method: 'POST', body: JSON.stringify(rows) })

// ---------------------------------------------------------------------------------------------
const built: { paper: SrcPaper; tests: OutTest[][] }[] = []
for (const paper of papers) {
  const tests: OutTest[][] = []
  for (const [i, q] of paper.questions.entries()) tests.push(await buildTests(q, `${paper.key} Q${i + 1}`))
  built.push({ paper, tests })
}
for (const db of pg.values()) await db.close()

let qCount = 0, tCount = 0, hCount = 0
for (const { paper, tests } of built) {
  const marks = paper.questions.reduce((a, q) => a + (q.marks ?? 0), 0)
  qCount += paper.questions.length; tCount += tests.flat().length; hCount += tests.flat().filter((t) => t.hidden).length
  console.log(`${paper.subject.padEnd(6)} ${paper.title.padEnd(34)} ${String(paper.questions.length).padStart(2)} questions, ${String(marks).padStart(3)} marks, ${paper.durationMinutes} min`)
}
console.log(`\n${built.length} papers, ${qCount} questions, ${tCount} tests (${hCount} hidden)`)
if (problems.length) { console.log(`\n${problems.length} problems:\n${problems.join('\n')}`); if (COMMIT) process.exit(1) }
if (!COMMIT) { console.log('\nChecked only. Add --commit to write (papers go in as drafts).'); process.exit(0) }

const examTypes: { id: string; slug: string }[] = await rest('exam_types?select=id,slug&slug=in.(oppe-1,oppe-2)')
const examId = (slug: string) => {
  const id = examTypes.find((e) => e.slug === slug)?.id
  if (!id) throw new Error(`No exam type ${slug}: apply migration 0051 first.`)
  return id
}
const subjects: { id: string; slug: string }[] = await rest('subjects?select=id,slug&slug=in.(python,dbms)')
const subjectId = (slug: string) => subjects.find((s) => s.slug === slug)!.id

await insert('code_databases?on_conflict=key', databases.map((d) => ({ key: d.key, label: d.label, blurb: d.blurb, tables: d.tables, setup_sql: setupFor(d.key) })))
  .catch(async () => { for (const d of databases) await rest(`code_databases?key=eq.${d.key}`, { method: 'PATCH', body: JSON.stringify({ label: d.label, blurb: d.blurb, tables: d.tables, setup_sql: setupFor(d.key) }) }) })

for (const { paper, tests } of built) {
  const existing = await rest(`question_papers?select=id&notes=eq.${encodeURIComponent(`oppe-import:${paper.key}`)}`)
  if (existing.length) { console.log(`skip ${paper.title} (already imported)`); continue }
  const [qp] = await insert('question_papers', {
    subject_id: subjectId(paper.subject), exam_type_id: examId(paper.exam), title: paper.title, duration_minutes: paper.durationMinutes,
    total_marks: paper.questions.reduce((a, q) => a + (q.marks ?? 0), 0), status: 'draft', notes: `oppe-import:${paper.key}`,
  })
  const [set] = await insert('question_sets', { paper_id: qp.id, set_code: 'A', sort_order: 0 })
  if (paper.sections.length) await insert('code_sections', paper.sections.map((s, i) => ({ set_id: set.id, name: s.name, position: i, best_of: s.best_of, note: s.note })))
  for (const [i, q] of paper.questions.entries()) {
    const [row] = await insert('questions', {
      set_id: set.id, number: i + 1, type: 'programming', body: [{ type: 'text', md: tidyBody(q.body_md) }],
      marks: q.marks ?? 0, negative_marks: 0, topics: q.section ? [q.section] : [], difficulty: q.difficulty ?? null, status: 'published',
    })
    await insert('code_specs', {
      question_id: row.id, title: q.title, language: q.language, starter_code: q.starter_code ?? null, harness: q.harness ?? null,
      database_key: q.language === 'sql' || q.language === 'python-pg' ? (q.db ?? null) : null,
      setup_sql: q.language === 'python-pg' ? setupFor(q.db) : null, ordered: q.ordered ?? false,
      input_labels: q.input_labels ?? null, section: q.section ?? null,
    })
    await insert('code_tests', tests[i].map((t) => ({ question_id: row.id, ...t })))
    if (q.solution_md) await insert('solutions', { question_id: row.id, kind: 'official', body: [{ type: 'text', md: q.solution_md }], status: 'approved' })
  }
  console.log(`wrote ${paper.title} (draft)`)
}
