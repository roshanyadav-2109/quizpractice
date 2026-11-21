/**
 * Import System Commands OPPE past papers (shell, sed, awk) into Quiz Space, from paper files.
 *
 *   npx tsx scripts/oppe/import-shell.mts <folder>                # build and check only
 *   npx tsx scripts/oppe/import-shell.mts <folder> --commit       # write, as drafts
 *   npx tsx scripts/oppe/import-shell.mts <folder> --commit --only=sysc-may-2026-oppe-1
 *
 * A folder holds .txt files, one paper each, or .json files (the same data, as the generators write it).
 *
 *   @@paper key=sysc-may-2026-oppe-1 exam=oppe-1 term=2026-may      (or date=YYYY-MM-DD)
 *   @@question Title | marks | kind          kind: bash (default), sed, sed-n or awk
 *   @@body          the question, in markdown
 *   @@starter       what the student starts from (a default per kind otherwise)
 *   @@harness       a wrapper around the student's code: {{code}} marks where it goes (see CODE_MARKER)
 *   @@solution      a reference solution: just the student's part
 *   @@test          one test's standard input; "@@test hidden" for a private one
 *   @@args          the test's command-line arguments, one per line
 *   @@expect        optional: the output the paper gives for that test
 *
 * Every solution is run here in the engine the browser uses (public/runtimes), once per test; the test's expected
 * output is what it printed, and where the paper gives one the two must agree, so a wrong solution or a misread
 * test stops the import. The same programs also run in the machine's own bash, sed and awk, and a difference is
 * reported (not fatal), which is how an engine quirk shows up before a student meets it. A starter that already
 * passes every test is reported as well. Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
 */
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { normalizeOutput, outputDigest } from '../../src/lib/code/grading'
import { CODE_MARKER } from '../../src/lib/code/check'

const [folder, ...flags] = process.argv.slice(2)
if (!folder) throw new Error('Pass the folder of paper files.')
const COMMIT = flags.includes('--commit')
const SKIP = flags.includes('--skip-failing')
const skipped: string[] = []
const only = flags.find((f) => f.startsWith('--only='))?.slice('--only='.length)

type Kind = 'bash' | 'sed' | 'sed-n' | 'sed-f' | 'sed-nf' | 'awk'
interface Test { hidden: boolean; stdin: string; args: string[]; expect: string | null; files?: Record<string, string>; allowEmpty?: boolean }
interface Question { title: string; marks: number; kind: Kind; body: string; starter: string | null; harness: string | null; solution: string; tests: Test[]; section?: string | null; explanation?: string | null }
interface Paper { key: string; exam: string; date: string | null; term: string | null; title: string; questions: Question[]; setCode?: string | null; sections?: { name: string; best_of: number | null; note: string | null }[] }

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const EXAM_NAME: Record<string, string> = { 'oppe-1': 'OPPE 1', 'oppe-2': 'OPPE 2', 'oppe-extra': 'OPPE extra' }
const SEASON: Record<string, string> = { jan: 'Jan', may: 'May', sep: 'Sep' }

/** How each kind of answer is run: the student's code is a file, which the exam runs with the same command. */
const END = '__QS_CODE__'
const wrap = (file: string, run: string) => `cat > ${file} <<'${END}'\n${CODE_MARKER}\n${END}\n${run}\n`
const HARNESS: Record<Kind, string | null> = {
  bash: null,
  sed: wrap('script.sed', 'sed -Ef script.sed'),
  'sed-n': wrap('script.sed', 'sed -nEf script.sed'),
  // The 2023 papers: sed -f with a basic regular expression (\( \) \{ \}), not -E.
  'sed-f': wrap('script.sed', 'sed -f script.sed'),
  'sed-nf': wrap('script.sed', 'sed -nf script.sed'),
  awk: wrap('script.awk', 'gawk -f script.awk'),
}
const STARTER: Record<Kind, string> = {
  bash: '#!/usr/bin/env bash\n# Write your script here\n',
  sed: '#!/usr/bin/sed -Ef\n# Write your sed script here\n',
  'sed-n': '#!/usr/bin/sed -nEf\n# Write your sed script here\n',
  'sed-f': '#!/usr/bin/sed -f\n# Write your sed script here\n',
  'sed-nf': '#!/usr/bin/sed -nf\n# Write your sed script here\n',
  awk: '#!/usr/bin/gawk -f\n# Write your awk script here\n',
}
const FENCE: Record<Kind, string> = { bash: 'bash', sed: 'sed', 'sed-n': 'sed', 'sed-f': 'sed', 'sed-nf': 'sed', awk: 'awk' }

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
      paper = { key: kv.key, exam: kv.exam ?? 'oppe-1', date: kv.date ?? null, term: kv.date ? null : (kv.term ?? null), title: kv.title ? kv.title.replace(/_/g, ' ') : '', questions: [] }
    } else if (tag === 'question') {
      const [title, marks, kind] = arg.split('|').map((s) => s.trim())
      q = { title, marks: Number(marks ?? 10), kind: (kind as Kind) || 'bash', body: '', starter: null, harness: null, solution: '', tests: [] }
      paper!.questions.push(q)
    } else if (tag === 'body') q!.body = content.trim()
    else if (tag === 'section') q!.section = arg
    else if (tag === 'explanation') q!.explanation = content.trim()
    else if (tag === 'starter') q!.starter = content.replace(/^\n+/, '') + '\n'
    else if (tag === 'harness') q!.harness = content.replace(/^\n+/, '') + '\n'
    else if (tag === 'solution') q!.solution = content.replace(/^\n+/, '') + '\n'
    else if (tag === 'test') q!.tests.push({ hidden: arg === 'hidden', stdin: content ? `${content}\n` : '', args: [], expect: null })
    else if (tag === 'args') q!.tests.at(-1)!.args = content.split('\n').filter(Boolean)
    else if (tag === 'expect') q!.tests.at(-1)!.expect = content
    else throw new Error(`${file}: unknown block @@${tag}`)
  }
  if (!paper) throw new Error(`${file}: no @@paper line`)
  return paper
}

function titleOf(paper: Paper): string {
  const exam = EXAM_NAME[paper.exam]
  const set = paper.setCode ? ` Set ${paper.setCode}` : ''
  if (paper.date) return `${exam}, ${Number(paper.date.slice(8, 10))} ${MONTH[Number(paper.date.slice(5, 7)) - 1]} ${paper.date.slice(0, 4)}${set}`
  const m = /^(\d{4})-(jan|may|sep)$/.exec(paper.term ?? '')
  return m ? `${exam}, ${SEASON[m[2]]} ${m[1]}${set}` : `${exam}, Additional${set}`
}

// ---- the engine the browser uses, run as its worker does (src/lib/code/shell-runner.ts) --------------------------
const engine = await import(pathToFileURL(resolve('public/runtimes/just-bash-3.6.0.js')).href)
async function runEngine(program: string, stdin: string, args: string[], files: Record<string, string> = {}): Promise<string> {
  const home = '/home/user'
  const bash = new engine.Bash({ files: { ...Object.fromEntries(Object.entries(files).map(([k, v]) => [`${home}/${k}`, v])), [`${home}/main.sh`]: program }, cwd: home, env: { HOME: home, USER: 'user' }, customCommands: engine.extraCommands })
  const quote = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'"
  // A program that never ends is reported, not waited for (the engine cannot be cancelled from here).
  const timeout = new Promise<null>((done) => setTimeout(() => done(null), 20000))
  const r = await Promise.race([bash.exec(['bash', 'main.sh', ...args.map(quote)].join(' '), { stdin }), timeout])
  if (!r) return '\u0000TIMEOUT after 20 seconds'
  return r.exitCode ? `\u0000EXIT ${r.exitCode} ${(r.stderr || '').trim().split('\n')[0]}` : r.stdout
}

/** The same program in this machine's own bash, with gawk as awk if it is there. Null when a tool is missing. */
function runReal(program: string, stdin: string, args: string[], files: Record<string, string> = {}): string | null {
  const dir = mkdtempSync(join(tmpdir(), 'oppe-sh-'))
  try {
    writeFileSync(join(dir, 'main.sh'), program.replace(/\bgawk -f\b/g, 'awk -f'))
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true })
      writeFileSync(join(dir, name), text)
    }
    const r = spawnSync('bash', ['main.sh', ...args], { cwd: dir, input: stdin, encoding: 'utf8', timeout: 15000 })
    if (/command not found/.test(r.stderr ?? '')) return null
    return r.status === 0 ? r.stdout : null
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const programOf = (q: Question, code: string) => {
  const harness = q.harness ?? HARNESS[q.kind]
  return harness ? harness.replace(CODE_MARKER, () => code) : code
}

const files = readdirSync(folder).filter((f) => /\.(txt|json)$/.test(f)).sort()
const papers: Paper[] = files.map((f) => {
  const text = readFileSync(join(folder, f), 'utf8')
  return f.endsWith('.json') ? (JSON.parse(text) as Paper) : parse(text, f)
})
for (const p of papers) if (!p.title) p.title = titleOf(p)
// A paper file that names its questions' sections (practice sets) gets them as the paper's sections, in order of first use.
for (const p of papers) if (!p.sections?.length) p.sections = [...new Set(p.questions.map((q) => q.section).filter(Boolean))].map((name) => ({ name: name as string, best_of: null, note: null }))

const problems: string[] = []
const notes: string[] = []
interface OutTest { position: number; hidden: boolean; stdin: string; expected: string | null; expected_hash: string; setup_sql: null; files: Record<string, string> | null; argv: string[] | null; output_files: null }
const built: { paper: Paper; tests: OutTest[][] }[] = []

for (const paper of papers) {
  if (only && paper.key !== only) continue
  const tests: OutTest[][] = []
  const dropped = new Set<number>()
  for (const [i, q] of paper.questions.entries()) {
    const where = `${paper.key} Q${i + 1} (${q.title})`
    const mark = problems.length
    const out: OutTest[] = []
    for (const [j, t] of q.tests.entries()) {
      const got = await runEngine(programOf(q, q.solution), t.stdin, t.args, t.files)
      if (got.startsWith('\u0000')) { problems.push(`${where} test ${j + 1}: ${got.slice(1)}`); continue }
      if (!normalizeOutput(got) && t.expect !== '' && !t.allowEmpty) problems.push(`${where} test ${j + 1}: the solution printed nothing`)
      if (t.expect != null && normalizeOutput(got) !== normalizeOutput(t.expect)) {
        problems.push(`${where} test ${j + 1}: the paper expects\n${t.expect}\n  but the solution printed\n${got}`)
      }
      const real = runReal(programOf(q, q.solution), t.stdin, t.args, t.files)
      if (real !== null && normalizeOutput(real) !== normalizeOutput(got)) notes.push(`${where} test ${j + 1}: this machine's tools print\n${real}\n  the browser engine prints\n${got}`)
      out.push({ position: j + 1, hidden: t.hidden, stdin: t.stdin, expected: t.hidden ? null : normalizeOutput(got), expected_hash: await outputDigest(got), setup_sql: null, files: t.files && Object.keys(t.files).length ? t.files : null, argv: t.args.length ? t.args : null, output_files: null })
    }
    if (!out.some((t) => !t.hidden)) problems.push(`${where}: no visible test`)
    if (!out.some((t) => t.hidden)) problems.push(`${where}: no hidden test`)
    const starter = q.starter ?? STARTER[q.kind]
    const starterOut = await Promise.all(q.tests.map((t) => runEngine(programOf(q, starter), t.stdin, t.args, t.files)))
    let starterPasses = 0
    for (const j of q.tests.keys()) if (out[j] && (await outputDigest(starterOut[j])) === out[j].expected_hash) starterPasses++
    if (starterPasses === q.tests.length) problems.push(`${where}: the starter already passes every test`)
    if (SKIP && problems.length > mark) {
      // --skip-failing: a question whose reference solution does not reproduce its own tests here is left out, not fixed.
      skipped.push(where)
      problems.length = mark
      dropped.add(i)
      continue
    }
    tests.push(out)
  }
  if (dropped.size) {
    paper.questions = paper.questions.filter((_, i) => !dropped.has(i))
    // "Solve any 3 of 8" with only 2 left is "solve both".
    for (const section of paper.sections ?? []) {
      const left = paper.questions.filter((q) => q.section === section.name).length
      if (section.best_of && section.best_of > left) section.best_of = left || null
      if (section.best_of) section.note = `Solve any ${section.best_of} of the ${left} questions.`
    }
    paper.sections = (paper.sections ?? []).filter((s) => paper.questions.some((q) => q.section === s.name))
  }
  if (!paper.questions.length) continue
  built.push({ paper, tests })
  console.log(`${paper.title.padEnd(22)} ${String(paper.questions.length).padStart(2)} questions, ${paper.questions.reduce((a, q) => a + q.marks, 0)} marks, ${tests.flat().length} tests (${tests.flat().filter((t) => t.hidden).length} hidden)`)
}
if (notes.length && !SKIP) console.log(`\n${notes.length} differences from this machine's own tools (not fatal):\n${notes.join('\n')}`)
if (skipped.length) console.log(`\nLeft out, ${skipped.length} questions whose solution does not reproduce its own tests here:\n${skipped.join('\n')}`)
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
const [subject]: { id: string }[] = await rest('subjects?select=id&slug=eq.system-commands')
for (const { paper, tests } of built) {
  const existing = await rest(`question_papers?select=id&notes=eq.${encodeURIComponent(`oppe-import:${paper.key}`)}`)
  if (existing.length) { console.log(`skip ${paper.title} (already imported)`); continue }
  const [qp] = await insert('question_papers', {
    subject_id: subject.id, exam_type_id: examTypes.find((e) => e.slug === paper.exam)!.id, title: paper.title,
    session_date: paper.date, term: paper.term, duration_minutes: null,
    total_marks: paper.questions.reduce((a, q) => a + q.marks, 0), status: 'draft', notes: `oppe-import:${paper.key}`,
  })
  const [set] = await insert('question_sets', { paper_id: qp.id, set_code: paper.setCode ?? 'A', sort_order: 0 })
  if (paper.sections?.length) await insert('code_sections', paper.sections.map((x, i) => ({ set_id: set.id, name: x.name, position: i, best_of: x.best_of, note: x.note })))
  for (const [i, q] of paper.questions.entries()) {
    const [row] = await insert('questions', {
      set_id: set.id, number: i + 1, type: 'programming', body: [{ type: 'text', md: q.body }],
      marks: q.marks, negative_marks: 0, topics: q.section ? [q.section] : [], difficulty: null, status: 'published',
    })
    await insert('code_specs', {
      question_id: row.id, title: q.title, language: 'shell', starter_code: q.starter ?? STARTER[q.kind], harness: q.harness ?? HARNESS[q.kind],
      database_key: null, setup_sql: null, ordered: false, input_labels: null, section: q.section ?? null,
    })
    await insert('code_tests', tests[i].map((t) => ({ question_id: row.id, ...t })))
    await insert('solutions', { question_id: row.id, kind: 'official', body: [{ type: 'text', md: `\`\`\`${FENCE[q.kind]}\n${q.solution.replace(/\n+$/, '')}\n\`\`\`${q.explanation ? `\n\n${q.explanation.trim()}` : ''}` }], status: 'approved' })
  }
  console.log(`wrote ${paper.title} (draft)`)
}
