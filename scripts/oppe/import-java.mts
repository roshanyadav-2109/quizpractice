/**
 * Import Java OPPE past papers into Quiz Space, from hand-written paper files (one .txt per paper).
 *
 *   npx tsx scripts/oppe/import-java.mts <folder>                # build and check only
 *   npx tsx scripts/oppe/import-java.mts <folder> --commit       # write, as drafts
 *   npx tsx scripts/oppe/import-java.mts <folder> --commit --only=java-26-jun-2022
 *
 * A paper file:
 *
 *   @@paper key=java-26-jun-2022 exam=oppe-1 date=2022-06-26          (or term=2023-sep)
 *   @@question Copy constructor: tourists | 10                         (title | marks)
 *   @@body          the question, in markdown
 *   @@starter       the code the student starts from
 *   @@solution      a reference solution: the whole program
 *   @@test          one test's input; "@@test hidden" for a private one
 *   @@expect        optional: the output the paper gives for that input
 *
 * Every solution is compiled and run here with the local JDK (javac and java on the PATH). Each
 * test's expected output is the solution's output, and where the paper gives one, the two must
 * agree, so a wrong solution or a misread test stops the import. A starter that already passes
 * every test is reported too. Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from
 * .env.local.
 */
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { normalizeOutput, outputDigest } from '../../src/lib/code/grading'

const [folder, ...flags] = process.argv.slice(2)
if (!folder) throw new Error('Pass the folder of paper files.')
const COMMIT = flags.includes('--commit')
const only = flags.find((f) => f.startsWith('--only='))?.slice('--only='.length)

interface Test { hidden: boolean; stdin: string; expect: string | null }
interface Question { title: string; marks: number; body: string; starter: string; solution: string; tests: Test[]; section?: string | null; explanation?: string | null }
interface Paper { key: string; exam: string; date: string | null; term: string | null; title: string; questions: Question[] }

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const EXAM_NAME: Record<string, string> = { 'oppe-1': 'OPPE 1', 'oppe-2': 'OPPE 2', 'oppe-extra': 'OPPE extra' }

function parse(text: string, file: string): Paper {
  const blocks = text.replace(/\r\n/g, '\n').split(/^@@/m).slice(1)
  let paper: Paper | null = null
  let q: Question | null = null
  for (const block of blocks) {
    const nl = block.indexOf('\n')
    const head = (nl < 0 ? block : block.slice(0, nl)).trim()
    const content = nl < 0 ? '' : block.slice(nl + 1).replace(/\n+$/, '')
    const [tag, ...rest] = head.split(/\s+/)
    const arg = rest.join(' ')
    if (tag === 'paper') {
      const kv = Object.fromEntries([...arg.matchAll(/(\w+)=(\S+)/g)].map((m) => [m[1], m[2]]))
      const date = kv.date ?? null
      const term = date ? null : (kv.term ?? null)
      const when = date
        ? `${Number(date.slice(8, 10))} ${MONTH[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`
        : term
          ? `${term.slice(5, 6).toUpperCase()}${term.slice(6)} ${term.slice(0, 4)}`
          : 'Additional'
      paper = { key: kv.key, exam: kv.exam ?? 'oppe-1', date, term, title: kv.title ? kv.title.replace(/_/g, ' ') : `${EXAM_NAME[kv.exam ?? 'oppe-1']}, ${when}`, questions: [] }
    } else if (tag === 'question') {
      const [title, marks] = arg.split('|').map((s) => s.trim())
      q = { title, marks: Number(marks ?? 10), body: '', starter: '', solution: '', tests: [] }
      paper!.questions.push(q)
    } else if (tag === 'body') q!.body = content.trim()
    else if (tag === 'section') q!.section = arg
    else if (tag === 'explanation') q!.explanation = content.trim()
    else if (tag === 'starter') q!.starter = content.replace(/^\n+/, '')
    else if (tag === 'solution') q!.solution = content.replace(/^\n+/, '')
    else if (tag === 'test') q!.tests.push({ hidden: arg === 'hidden', stdin: content ? `${content}\n` : '', expect: null })
    else if (tag === 'expect') q!.tests.at(-1)!.expect = content
    else throw new Error(`${file}: unknown block @@${tag}`)
  }
  if (!paper) throw new Error(`${file}: no @@paper line`)
  return paper
}

const PUBLIC_CLASS = /\bpublic\s+(?:final\s+|abstract\s+)*class\s+([A-Za-z_$][\w$]*)/
const MAIN_CLASS = /\bclass\s+([A-Za-z_$][\w$]*)[^{]*\{(?:(?!\bclass\s)[\s\S])*?\bpublic\s+static\s+void\s+main\s*\(/

/** Compiles a program the way the runner does, then runs it once per input. Null when it does not compile. */
function runAll(code: string, inputs: string[]): { out: string[]; error: string | null } {
  const dir = mkdtempSync(join(tmpdir(), 'oppe-java-'))
  try {
    const file = `${code.match(PUBLIC_CLASS)?.[1] ?? 'Main'}.java`
    const main = code.match(MAIN_CLASS)?.[1]
    if (!main) return { out: [], error: 'no main class' }
    writeFileSync(join(dir, file), code)
    const javac = spawnSync('javac', ['-encoding', 'UTF-8', '-nowarn', '-d', 'classes', file], { cwd: dir, encoding: 'utf8' })
    if (javac.status !== 0) return { out: [], error: (javac.stderr || javac.stdout).trim().split('\n').slice(0, 3).join(' / ') }
    const out = inputs.map((stdin) => {
      const r = spawnSync('java', ['-cp', 'classes', main], { cwd: dir, input: stdin, encoding: 'utf8', timeout: 15000 })
      return r.status === 0 ? r.stdout : `\u0000ERROR ${(r.stderr || '').trim().split('\n')[0]}`
    })
    return { out, error: null }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const papers = readdirSync(folder).filter((f) => f.endsWith('.txt')).sort().map((f) => parse(readFileSync(join(folder, f), 'utf8'), f))
const problems: string[] = []
interface OutTest { position: number; hidden: boolean; stdin: string; expected: string | null; expected_hash: string; setup_sql: null; files: null; argv: null; output_files: null }
const built: { paper: Paper; tests: OutTest[][] }[] = []

for (const paper of papers) {
  if (only && paper.key !== only) continue
  const tests: OutTest[][] = []
  for (const [i, q] of paper.questions.entries()) {
    const where = `${paper.key} Q${i + 1} (${q.title})`
    const inputs = q.tests.map((t) => t.stdin)
    const ref = runAll(q.solution, inputs)
    if (ref.error) { problems.push(`${where}: solution: ${ref.error}`); tests.push([]); continue }
    if (q.starter.match(PUBLIC_CLASS)?.[1] !== q.solution.match(PUBLIC_CLASS)?.[1]) problems.push(`${where}: starter and solution have different public classes`)
    const out: OutTest[] = []
    for (const [j, t] of q.tests.entries()) {
      const got = ref.out[j]
      if (got.startsWith('\u0000')) { problems.push(`${where} test ${j + 1}: ${got.slice(1)}`); continue }
      if (!normalizeOutput(got)) problems.push(`${where} test ${j + 1}: the solution printed nothing`)
      if (t.expect != null && normalizeOutput(got) !== normalizeOutput(t.expect)) {
        problems.push(`${where} test ${j + 1}: the paper expects\n${t.expect}\n  but the solution printed\n${got}`)
      }
      out.push({ position: j + 1, hidden: t.hidden, stdin: t.stdin, expected: t.hidden ? null : normalizeOutput(got), expected_hash: await outputDigest(got), setup_sql: null, files: null, argv: null, output_files: null })
    }
    if (!out.some((t) => !t.hidden)) problems.push(`${where}: no visible test`)
    if (!out.some((t) => t.hidden)) problems.push(`${where}: no hidden test`)
    const starter = runAll(q.starter, inputs)
    if (!starter.error && starter.out.every((o, j) => normalizeOutput(o) === normalizeOutput(ref.out[j]))) problems.push(`${where}: the starter already passes every test`)
    tests.push(out)
  }
  built.push({ paper, tests })
  const marks = paper.questions.reduce((a, q) => a + q.marks, 0)
  console.log(`${paper.title.padEnd(26)} ${String(paper.questions.length).padStart(2)} questions, ${marks} marks, ${tests.flat().length} tests`)
}
if (problems.length) {
  console.log(`\n${problems.length} problems:\n${problems.join('\n')}`)
  process.exit(1)
}
if (!COMMIT) { console.log('\nAll solutions agree with their papers. Add --commit to write (papers go in as drafts).'); process.exit(0) }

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

const examTypes: { id: string; slug: string }[] = await rest('exam_types?select=id,slug&slug=in.(oppe-1,oppe-2,oppe-extra)')
const [java]: { id: string }[] = await rest('subjects?select=id&slug=eq.java')
for (const { paper, tests } of built) {
  const existing = await rest(`question_papers?select=id&notes=eq.${encodeURIComponent(`oppe-import:${paper.key}`)}`)
  if (existing.length) { console.log(`skip ${paper.title} (already imported)`); continue }
  const [qp] = await insert('question_papers', {
    subject_id: java.id, exam_type_id: examTypes.find((e) => e.slug === paper.exam)!.id, title: paper.title,
    session_date: paper.date, term: paper.term, duration_minutes: null,
    total_marks: paper.questions.reduce((a, q) => a + q.marks, 0), status: 'draft', notes: `oppe-import:${paper.key}`,
  })
  const [set] = await insert('question_sets', { paper_id: qp.id, set_code: 'A', sort_order: 0 })
  const names = [...new Set(paper.questions.map((q) => q.section).filter(Boolean))] as string[]
  if (names.length) await insert('code_sections', names.map((name, i) => ({ set_id: set.id, name, position: i, best_of: null, note: null })))
  for (const [i, q] of paper.questions.entries()) {
    const [row] = await insert('questions', {
      set_id: set.id, number: i + 1, type: 'programming', body: [{ type: 'text', md: q.body }],
      marks: q.marks, negative_marks: 0, topics: q.section ? [q.section] : [], difficulty: null, status: 'published',
    })
    await insert('code_specs', {
      question_id: row.id, title: q.title, language: 'java', starter_code: q.starter, harness: null,
      database_key: null, setup_sql: null, ordered: false, input_labels: null, section: q.section ?? null,
    })
    await insert('code_tests', tests[i].map((t) => ({ question_id: row.id, ...t })))
    await insert('solutions', { question_id: row.id, kind: 'official', body: [{ type: 'text', md: `\`\`\`java\n${q.solution}\n\`\`\`${q.explanation ? `\n\n${q.explanation}` : ''}` }], status: 'approved' })
  }
  console.log(`wrote ${paper.title} (draft)`)
}
