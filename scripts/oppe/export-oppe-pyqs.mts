/**
 * Exports the past papers (PYQs) from the OPPE practice site's database into one file for
 * import-oppe.mts. Mock tests are left out.
 *
 *   npx tsx scripts/oppe/export-oppe-pyqs.mts <OPPE site .env.local> <out.json>
 *
 * The OPPE site's database is read through the Supabase management API with the
 * SUPABASE_ACCESS_TOKEN in that site's .env.local (read-only queries). Only what the import uses
 * is kept: no tags, sources, slugs or other bookkeeping of the site it came from. The question
 * of which database a SQL question uses is kept as `db` (from its "db:<key>" tag).
 */
import { readFileSync, writeFileSync } from 'node:fs'

const [envFile, outFile] = process.argv.slice(2)
if (!envFile || !outFile) throw new Error('Usage: export-oppe-pyqs.mts <OPPE site .env.local> <out.json>')
const env = Object.fromEntries(
  readFileSync(envFile, 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]),
)
const ref = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split('.')[0]

async function sql<T>(query: string): Promise<T[]> {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 300)}`)
  return JSON.parse(text) as T[]
}

const PYQ = `select t.id from test_sets t where t.category = 'pyq'`
const sets = await sql<{ id: string; subject: string; title: string; duration_seconds: number | null; sort_order: number }>(
  `select t.id, s.slug as subject, t.title, t.duration_seconds, t.sort_order
     from test_sets t join subjects s on s.id = t.subject_id
    where t.category = 'pyq' order by s.slug, t.sort_order`,
)
const links = await sql<{ set_id: string; question_id: string; section: string | null; marks: number | null; sort_order: number }>(
  `select set_id, question_id, section, marks, sort_order from test_set_questions where set_id in (${PYQ}) order by set_id, sort_order`,
)
const sections = await sql<{ set_id: string; name: string; best_of: number | null; note: string | null; sort_order: number }>(
  `select set_id, name, best_of, note, sort_order from test_set_sections where set_id in (${PYQ}) order by set_id, sort_order`,
)
const questions = await sql<Record<string, unknown> & { tags: string[] | null }>(
  `select id, title, body_md, solution_md, difficulty, kind, language, tests, setup_sql, input_labels, starter_code, harness, tags
     from questions where id in (select question_id from test_set_questions where set_id in (${PYQ}))`,
)

writeFileSync(
  outFile,
  JSON.stringify(
    {
      sets,
      links,
      sections,
      questions: questions.map(({ tags, ...q }) => ({ ...q, db: tags?.find((t) => t.startsWith('db:'))?.slice(3) ?? null })),
    },
    null,
    1,
  ),
)
console.log(`${sets.length} past papers, ${questions.length} questions -> ${outFile}`)
