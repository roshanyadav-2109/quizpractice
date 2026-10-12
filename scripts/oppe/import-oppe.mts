/**
 * Import the OPPE past papers (Python and DBMS) into Quiz Space, from the file written by
 * export-oppe-pyqs.mts. Mock tests are not imported.
 *
 *   npx tsx scripts/oppe/import-oppe.mts <oppe-pyqs.json>            # check only
 *   npx tsx scripts/oppe/import-oppe.mts <oppe-pyqs.json> --commit   # write
 *   npx tsx scripts/oppe/import-oppe.mts <oppe-pyqs.json> --dump=out.json   # also write what it built
 *   npx tsx scripts/oppe/import-oppe.mts <oppe-pyqs.json> --commit --only=dbms-6-apr-2025   # one paper
 *
 * Python papers are filed under OPPE 1 and DBMS papers under OPPE 2; a paper can be refiled
 * from its admin page. Papers are written as drafts: nothing shows until one is published.
 *
 * Nothing of the site the questions were kept on comes along: database setups lose their
 * comments (export-tool headers with hosts and timestamps), question text loses that site's own
 * schema blocks, and papers get keys of their own.
 *
 * Hidden tests keep only a digest of their answer. A SQL question's test is worked out here, by
 * running its reference query (from its solution) on its database in a local Postgres (PGlite),
 * so the reference query itself never reaches the browser. Each database's tables and keys are
 * read the same way, for the schema diagram.
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { normalizeOutput, outputDigest, rowsDigest, isOrderSensitive, type SqlResultLike } from '../../src/lib/code/grading'
import { runSqlAnswer, type SqlDb } from '../../src/lib/code/sql-exec'
import { tidyBody } from './tidy-body.mjs'

const [file, ...flags] = process.argv.slice(2)
if (!file) throw new Error('Pass the file written by export-oppe-pyqs.mts.')
const COMMIT = flags.includes('--commit')

// ---------------------------------------------------------------------------------------------
// The export.
// ---------------------------------------------------------------------------------------------
interface ExpTest { stdin?: string; expected?: string | null; expected_hash?: string; hidden?: boolean; files?: Record<string, string>; argv?: string[] }
interface ExpQuestion {
  id: string; title: string; body_md: string; solution_md: string | null; difficulty: string | null
  kind: 'coding' | 'sql'; tests: ExpTest[] | null; setup_sql: string | null; input_labels: string[] | null
  starter_code: string | null; harness: string | null; db: string | null
  /** The text is already written as markdown (not copied off the exam portal), so it is not tidied. */
  prepared?: boolean
}
const src: {
  /** `exam` files a set under another exam than its subject's usual one (Python OPPE 2 papers). */
  sets: { id: string; subject: string; title: string; duration_seconds: number | null; exam?: 'oppe-1' | 'oppe-2' }[]
  links: { set_id: string; question_id: string; section: string | null; marks: number | null }[]
  sections: { set_id: string; name: string; best_of: number | null; note: string | null }[]
  questions: ExpQuestion[]
} = JSON.parse(readFileSync(file, 'utf8'))

const EXAM = { python: { slug: 'oppe-1', name: 'OPPE 1' }, dbms: { slug: 'oppe-2', name: 'OPPE 2' } } as const
const EXAMS = { 'oppe-1': EXAM.python, 'oppe-2': EXAM.dbms } as const
const DB_LABEL: Record<string, string> = { flis: 'FLIS', lis: 'LIS', university: 'University', bookca: 'Book Catalogue', eshop: 'E-Shop' }
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** A database setup without its comments: they carry the export tool's header, host and time. */
const cleanSetup = (sql: string) =>
  sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*--/.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n'
/**
 * Question text without its schema: Quiz Space draws the database's tables beside the question,
 * so the old site's schema blocks, CREATE TABLE dumps, and "Database: X" notes listing the tables
 * would only repeat it. Everything else in the question stays.
 */
function cleanBody(md: string): string {
  return md
    .replace(/```schema[\s\S]*?```\s*/g, '')
    .replace(/```sql\s*\n[\s\S]*?```\s*/gi, (block) => (/CREATE\s+TABLE/i.test(block) ? '' : block))
    .replace(/^#{1,6}\s*Database schema\s*$/gim, '')
    // A "Database: X" heading, the sentence about it, and its list of tables.
    .replace(/^#{1,6}\s*Database:.*\n+(?:(?!#|\*\*Tables|---)[^\n]+\n+)?/gim, '')
    .replace(/^\*\*Tables\*\*.*$/gim, '')
    .replace(/(\n\s*---\s*)+\s*$/, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
const referenceSql = (solution: string | null) => solution?.match(/```sql\s*\n([\s\S]*?)```/)?.[1]?.trim() ?? null

/** "PYQ - May 2024 Set 1" -> "May 2024 Set 1"; "DBMS PYQ - 6 Apr 2025" -> "6 Apr 2025"; "OPPE — January 2026" -> "January 2026". */
const label = (title: string) => title.replace(/^(DBMS\s+)?PYQ\s*[-—]\s*/i, '').replace(/^OPPE\s*[-—]\s*/i, '').trim()
/** A full date in the label ("6 Apr 2025") as the paper's date; months and terms alone stay undated. */
function sessionDate(text: string): string | null {
  const m = text.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})$/)
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) + 1 : 0
  return m && month ? `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null
}
/** "May 2024 Set 1" -> term "2024-may", set "1": a paper known only by its term, not its day. */
function termOf(text: string): { term: string | null; setCode: string } {
  const m = text.match(/^(Jan|January|May|Sep|September)\s+(\d{4})(?:\s+Set\s+(\d+))?$/i)
  if (!m) return { term: null, setCode: 'A' }
  return { term: `${m[2]}-${m[1].slice(0, 3).toLowerCase()}`, setCode: m[3] ?? 'A' }
}
const slugify = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

interface Question {
  title: string; body: string; solution: string | null; difficulty: string | null; marks: number; section: string | null
  language: 'python' | 'sql' | 'python-pg'; starter: string | null; harness: string | null; inputLabels: string[] | null
  db: string | null; setup: string | null; reference: string | null; ordered: boolean; tests: ExpTest[]
}
interface Paper {
  key: string; subject: 'python' | 'dbms'; exam: (typeof EXAM)[keyof typeof EXAM]; title: string; date: string | null
  /** For a paper named by its term ("May 2024 Set 1"): the term ("2024-may") and the set number. */
  term: string | null; setCode: string
  minutes: number | null; sections: { name: string; best_of: number | null; note: string | null }[]; questions: Question[]
}

const byId = new Map(src.questions.map((q) => [q.id, q]))
const papers: Paper[] = src.sets.map((set) => {
  const subject = set.subject as 'python' | 'dbms'
  const exam = set.exam ? EXAMS[set.exam] : EXAM[subject]
  const text = label(set.title)
  return {
    // A paper filed under another exam than the subject's usual one has the exam in its key.
    key: set.exam && set.exam !== EXAM[subject].slug ? `${subject}-${set.exam}-${slugify(text)}` : `${subject}-${slugify(text)}`,
    subject,
    exam,
    title: `${exam.name}, ${text}`,
    date: sessionDate(text),
    ...termOf(text),
    minutes: set.duration_seconds ? Math.round(set.duration_seconds / 60) : null,
    sections: src.sections.filter((s) => s.set_id === set.id).map(({ name, best_of, note }) => ({ name, best_of, note })),
    questions: src.links
      .filter((link) => link.set_id === set.id)
      .map((link) => {
        const q = byId.get(link.question_id)!
        const setup = q.setup_sql ? cleanSetup(q.setup_sql) : null
        return {
          title: q.title,
          body: q.prepared ? q.body_md : tidyBody(cleanBody(q.body_md)),
          solution: q.solution_md,
          difficulty: q.difficulty,
          marks: link.marks ?? 0,
          section: link.section,
          language: q.kind === 'sql' ? ('sql' as const) : setup ? ('python-pg' as const) : ('python' as const),
          starter: q.starter_code,
          harness: q.harness,
          inputLabels: q.input_labels,
          db: q.db,
          setup,
          reference: q.kind === 'sql' ? referenceSql(q.solution_md) : null,
          // A SQL question with a harness is graded on that check query's rows, so its ORDER BY decides.
          ordered: q.kind === 'sql' ? isOrderSensitive(q.harness || referenceSql(q.solution_md)) : false,
          tests: q.tests ?? [],
        }
      }),
  }
})

// ---------------------------------------------------------------------------------------------
// Databases and tests: SQL answers and table layouts are worked out in a local Postgres.
// ---------------------------------------------------------------------------------------------
const pg = new Map<string, PGlite>()
async function db(setup: string) {
  let instance = pg.get(setup)
  if (!instance) {
    instance = new PGlite()
    await instance.exec(setup)
    pg.set(setup, instance)
  }
  return instance
}
/** The reference answer, run exactly as the browser runs a student's (sql-exec.ts), on a clone of the dataset. */
async function query(sql: string, setup: string, check: string | null = null): Promise<SqlResultLike> {
  return runSqlAnswer((await db(setup)) as unknown as SqlDb, sql, check)
}
const asText = (r: SqlResultLike) =>
  r.columns.length
    ? [r.columns.join(' | '), ...r.rows.map((row) => row.map((v) => (v === null ? 'NULL' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v))).join(' | '))].join('\n')
    : '(no rows)'

/** The tables a setup builds, with each column's type, primary keys and what each foreign key points at. */
async function tablesOf(setup: string) {
  const r = await (await db(setup)).query<{ t: string; col: string; typ: string; pk: boolean; fk: string | null }>(`
    select c.relname as t, a.attname as col, format_type(a.atttypid, a.atttypmod) as typ,
           exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p' and a.attnum = any (k.conkey)) as pk,
           (select cf.relname || '.' || af.attname
              from pg_constraint k
              join pg_class cf on cf.oid = k.confrelid
              join pg_attribute af on af.attrelid = k.confrelid and af.attnum = k.confkey[array_position(k.conkey, a.attnum)]
             where k.conrelid = c.oid and k.contype = 'f' and a.attnum = any (k.conkey) limit 1) as fk
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where n.nspname = 'public' and c.relkind = 'r'
     order by c.oid, a.attnum`)
  const short = (t: string) => t.replace('character varying', 'varchar').replace(/^character\b/, 'char').replace('timestamp without time zone', 'timestamp')
  const tables: { name: string; columns: { name: string; type: string; pk: boolean; fk: string | null }[] }[] = []
  for (const row of r.rows) {
    let table = tables.find((t) => t.name === row.t)
    if (!table) tables.push((table = { name: row.t, columns: [] }))
    table.columns.push({ name: row.col, type: short(row.typ), pk: row.pk, fk: row.fk })
  }
  return tables
}

interface OutTest { position: number; hidden: boolean; stdin: string; expected: string | null; expected_hash: string; setup_sql: string | null; files: Record<string, string> | null; argv: string[] | null; output_files: string[] | null }
const problems: string[] = []

async function buildTests(q: Question, where: string): Promise<OutTest[]> {
  if (q.language === 'sql') {
    // One test: the reference query on the question's own database.
    if (!q.setup || !q.reference) {
      problems.push(`${where}: no database or reference query`)
      return []
    }
    const r = await query(q.reference, q.setup, q.harness)
    if (r.error) {
      problems.push(`${where}: reference query failed: ${r.error}`)
      return []
    }
    return [{ position: 1, hidden: false, stdin: '', expected: asText(r), expected_hash: await rowsDigest(r, q.ordered), setup_sql: null, files: null, argv: null, output_files: null }]
  }
  const out: OutTest[] = []
  for (const [i, t] of q.tests.entries()) {
    const hidden = Boolean(t.hidden)
    // Some tests keep only a SHA-256 of the program's exact output (no text), which the checker
    // accepts as well; the test card then says it is checked against the reference output.
    const hashOnly = !t.expected && /^[0-9a-f]{64}$/i.test(t.expected_hash ?? '')
    if (t.expected == null && !hashOnly) {
      problems.push(`${where} test ${i + 1}: no expected output`)
      continue
    }
    out.push({
      position: i + 1, hidden, stdin: t.stdin ?? '',
      expected: hidden || hashOnly ? null : normalizeOutput(t.expected!),
      expected_hash: hashOnly ? t.expected_hash!.toLowerCase() : await outputDigest(t.expected!),
      setup_sql: null, files: t.files ?? null, argv: t.argv ?? null, output_files: null,
    })
  }
  if (!out.some((t) => !t.hidden)) problems.push(`${where}: no visible test, so Run would show nothing`)
  return out
}

// ---------------------------------------------------------------------------------------------
// Quiz Space, through the REST API with the service key.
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
const built: { paper: Paper; tests: OutTest[][] }[] = []
for (const paper of papers) {
  const tests: OutTest[][] = []
  for (const [i, q] of paper.questions.entries()) tests.push(await buildTests(q, `${paper.key} Q${i + 1}`))
  built.push({ paper, tests })
}

// One entry per database a question uses: its most common setup, and the tables it builds.
const databases: { key: string; label: string; setup_sql: string; tables: unknown }[] = []
for (const key of new Set(papers.flatMap((p) => p.questions.flatMap((q) => (q.db && q.setup ? [q.db] : []))))) {
  const setups = papers.flatMap((p) => p.questions.filter((q) => q.db === key && q.setup).map((q) => q.setup!))
  const common = [...new Set(setups)].sort((a, b) => setups.filter((s) => s === b).length - setups.filter((s) => s === a).length)[0]
  databases.push({ key, label: DB_LABEL[key] ?? key.toUpperCase(), setup_sql: common, tables: await tablesOf(common) })
}
for (const instance of pg.values()) await instance.close()

let qCount = 0, tCount = 0, hCount = 0
for (const { paper, tests } of built) {
  const marks = paper.questions.reduce((a, q) => a + q.marks, 0)
  qCount += paper.questions.length; tCount += tests.flat().length; hCount += tests.flat().filter((t) => t.hidden).length
  console.log(`${paper.exam.name.padEnd(7)} ${paper.subject.padEnd(7)} ${paper.title.padEnd(30)} ${String(paper.questions.length).padStart(2)} questions, ${String(marks).padStart(3)} marks${paper.date ? `, ${paper.date}` : ''}`)
}
console.log(`\n${built.length} papers, ${qCount} questions, ${tCount} tests (${hCount} hidden)`)
console.log(`databases: ${databases.map((d) => `${d.key} (${(d.tables as unknown[]).length} tables)`).join(', ')}`)
if (problems.length) { console.log(`\n${problems.length} problems:\n${problems.join('\n')}`); if (COMMIT) process.exit(1) }
// --dump=<file>: what would be written, for checking it locally (every question, test and solution).
const dump = flags.find((f) => f.startsWith('--dump='))?.slice('--dump='.length)
if (dump) {
  writeFileSync(dump, JSON.stringify({ papers: built.map(({ paper, tests }) => ({ ...paper, tests })), databases }))
  console.log(`\nwrote ${dump}`)
}
if (!COMMIT) { console.log('\nChecked only. Add --commit to write (papers go in as drafts).'); process.exit(0) }

const examTypes: { id: string; slug: string }[] = await rest('exam_types?select=id,slug&slug=in.(oppe-1,oppe-2)')
const examId = (slug: string) => {
  const id = examTypes.find((e) => e.slug === slug)?.id
  if (!id) throw new Error(`No exam type ${slug}: apply migration 0051 first.`)
  return id
}
const subjects: { id: string; slug: string }[] = await rest('subjects?select=id,slug&slug=in.(python,dbms)')
const subjectId = (slug: string) => subjects.find((s) => s.slug === slug)!.id

await insert('code_databases?on_conflict=key', databases).catch(async () => {
  for (const d of databases) await rest(`code_databases?key=eq.${d.key}`, { method: 'PATCH', body: JSON.stringify(d) })
})

const only = flags.find((f) => f.startsWith('--only='))?.slice('--only='.length)
for (const { paper, tests } of built) {
  if (only && paper.key !== only) continue
  const existing = await rest(`question_papers?select=id&notes=eq.${encodeURIComponent(`oppe-import:${paper.key}`)}`)
  if (existing.length) { console.log(`skip ${paper.title} (already imported)`); continue }
  const [qp] = await insert('question_papers', {
    subject_id: subjectId(paper.subject), exam_type_id: examId(paper.exam.slug), title: paper.title, session_date: paper.date, term: paper.date ? null : paper.term,
    duration_minutes: paper.minutes, total_marks: paper.questions.reduce((a, q) => a + q.marks, 0), status: 'draft', notes: `oppe-import:${paper.key}`,
  })
  const [set] = await insert('question_sets', { paper_id: qp.id, set_code: paper.setCode, sort_order: 0 })
  if (paper.sections.length) await insert('code_sections', paper.sections.map((s, i) => ({ set_id: set.id, name: s.name, position: i, best_of: s.best_of, note: s.note })))
  for (const [i, q] of paper.questions.entries()) {
    const [row] = await insert('questions', {
      set_id: set.id, number: i + 1, type: 'programming', body: [{ type: 'text', md: q.body }],
      marks: q.marks, negative_marks: 0, topics: q.section ? [q.section] : [], difficulty: q.difficulty, status: 'published',
    })
    await insert('code_specs', {
      question_id: row.id, title: q.title, language: q.language, starter_code: q.starter, harness: q.harness,
      database_key: q.db, setup_sql: q.setup, ordered: q.ordered,
      input_labels: q.inputLabels, section: q.section,
    })
    if (tests[i].length) await insert('code_tests', tests[i].map((t) => ({ question_id: row.id, ...t })))
    if (q.solution) await insert('solutions', { question_id: row.id, kind: 'official', body: [{ type: 'text', md: q.solution }], status: 'approved' })
  }
  console.log(`wrote ${paper.title} (draft)`)
}
