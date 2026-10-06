/**
 * Import question papers that are known only by their term (no exam day), converted from the official answer-key
 * PDFs by the scripts in scripts/answer-keys (convert.py, then sheets.py and upload-sheets.mjs).
 *
 *   npx tsx scripts/oppe/import-term-papers.mts <drive-final dir> <papers.json>            # list what would be imported
 *   npx tsx scripts/oppe/import-term-papers.mts <drive-final dir> <papers.json> --commit   # import, as drafts
 *
 * papers.json lists each paper: { id, exam, date, set, title, term } where `date` is the placeholder date its
 * file was converted under (1900-01-0N: the converter needs a date), and `term` is its real term ("2022-jan").
 *
 * The importer files a paper by (subject, exam, date), so every set is imported under the placeholder first; only
 * then is each paper's date cleared and its term set (the year column follows the date), as a paper known by its
 * term is stored. Papers go in as drafts. Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { config as loadEnv } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { importPaper } from '../../src/lib/import-paper'

loadEnv({ path: '.env.local', quiet: true })
const [root, metaPath, ...flags] = process.argv.slice(2)
if (!root || !metaPath) throw new Error('Pass the folder of converted papers and papers.json.')
const COMMIT = flags.includes('--commit')

interface Meta { id: string; exam: string; date: string; set: string; title: string; term: string }
const meta: Meta[] = JSON.parse(readFileSync(metaPath, 'utf8'))

const files: string[] = []
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f)
    if (statSync(p).isDirectory()) walk(p)
    else if (p.endsWith('.json')) files.push(p)
  }
}
walk(root)

// One paper per (exam, term): a set of the same paper shares it.
const noteOf = (m: Meta) => `term-import:system-commands-${m.exam}-${m.term}`
const jobs = files.sort().map((file) => {
  const paper = JSON.parse(readFileSync(file, 'utf8'))
  const m = meta.find((x) => x.exam === paper.exam_type && x.date === paper.session_date && x.set === paper.set_code)
  if (!m) throw new Error(`${file}: no entry in papers.json for ${paper.exam_type} ${paper.session_date} set ${paper.set_code}`)
  return { file, paper, m }
})
for (const { paper, m } of jobs) console.log(`${m.title.padEnd(22)} set ${paper.set_code.padEnd(3)} ${String(paper.questions.length).padStart(2)} questions, ${paper.total_marks} marks  (term ${m.term})`)
if (!COMMIT) { console.log('\nListed only. Add --commit to import (drafts).'); process.exit(0) }

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })

const paperIds = new Map<string, string>()
for (const { file, paper, m } of jobs) {
  const { data: existing } = await supabase.from('question_papers').select('id').eq('notes', noteOf(m)).limit(1)
  if (existing?.length) { console.log(`skip ${m.title} set ${paper.set_code} (already imported)`); continue }
  const r = await importPaper(paper, supabase, { publish: false })
  paperIds.set(noteOf(m), r.paperId)
  console.log(`imported ${m.title} set ${paper.set_code}: ${r.questionCount} questions, ${r.optionCount} options${r.warnings.length ? ` | ${r.warnings.join('; ')}` : ''}  (${file.split('/').slice(-2).join('/')})`)
}
for (const m of meta) {
  const id = paperIds.get(noteOf(m))
  if (!id) continue
  const { error } = await supabase.from('question_papers').update({ session_date: null, term: m.term, title: m.title, notes: noteOf(m) }).eq('id', id)
  if (error) throw new Error(`could not set the term of ${m.title}: ${error.message}`)
  paperIds.delete(noteOf(m))
  console.log(`filed ${m.title} under its term ${m.term}`)
}
