/**
 * Load the Important questions into the database.
 *
 *   npx tsx scripts/important/import.mts <paper.json> [more.json ...]            # check only
 *   npx tsx scripts/important/import.mts <paper.json> [more.json ...] --commit   # write, as a hidden draft
 *   npx tsx scripts/important/import.mts <paper.json> [more.json ...] --commit --publish   # write and put live
 *
 * Each file is one exam of one subject (Downloads/important-q/to_import.py). It becomes one set (quiz-1, quiz-2, end-term)
 * of the subject's "Important questions" paper, a draft under an exam type that is not active, so it shows on no public
 * page; its questions are drafts too. Re-running a file replaces that set's questions in place. Figures are uploaded to
 * Cloudinary on --commit. Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
 */
import { readFileSync } from 'node:fs'
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'

config({ path: '.env.local', quiet: true })
// The library reads its settings when it is first loaded, so it is loaded only after .env.local is in place.
const { importPaper, ImportError } = await import('../../src/lib/import-paper')
const { importPaperSchema } = await import('../../src/lib/blocks/schema')
const { v2: cloudinary } = await import('cloudinary')

// The site's own Cloudinary account is disabled, so figures go to the third account (the importer's own picker stops at
// the first account and cannot skip a disabled one). The account is recorded on each image as `cloud`, like any other
// image held outside the primary account.
const CLOUD = {
  cloud_name: process.env.CLOUDINARY_THIRD_CLOUD_NAME!,
  api_key: process.env.CLOUDINARY_THIRD_API_KEY!,
  api_secret: process.env.CLOUDINARY_THIRD_API_SECRET!,
}

type Raw = { subject: string; questions: { body: { type: string; image?: Record<string, unknown> }[] }[] }

async function uploadFigures(raw: Raw): Promise<number> {
  let n = 0
  for (const q of raw.questions) {
    for (const block of q.body) {
      const ref = block.type === 'image' ? block.image : undefined
      if (!ref?.source_url) continue
      const r = await cloudinary.uploader.upload(String(ref.source_url), {
        ...CLOUD, secure: true, overwrite: true, resource_type: 'image',
        public_id: `qp/important/${raw.subject}/${String(ref.public_id)}`,
        transformation: [{ crop: 'limit', width: 1600 }],
      })
      Object.assign(ref, { provider: 'cloudinary', public_id: r.public_id, version: r.version, format: r.format, width: r.width, height: r.height, cloud: CLOUD.cloud_name })
      delete ref.source_url
      n += 1
    }
  }
  return n
}

const files = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const COMMIT = process.argv.includes('--commit')
// --publish puts the list live (paper and questions published); without it a re-import leaves it a hidden draft.
const PUBLISH = process.argv.includes('--publish')
if (!files.length) throw new Error('Pass one or more paper JSON files.')

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const EXAM = { slug: 'important-questions', name: 'Important questions' }

async function ensureExamType() {
  const { data } = await supabase.from('exam_types').select('id, is_active').eq('slug', EXAM.slug).maybeSingle()
  if (data) return
  const { error } = await supabase.from('exam_types').insert({
    slug: EXAM.slug,
    name: EXAM.name,
    description: 'The Important questions section. Never listed as an exam.',
    sort_order: 99,
    is_active: false,
  })
  if (error) throw new Error(`Could not add the exam type: ${error.message}`)
  console.log('  added exam type', EXAM.slug, '(not active)')
}

if (COMMIT) await ensureExamType()
let failed = 0

for (const file of files) {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Raw
  const check = importPaperSchema.safeParse(raw)
  if (!check.success) {
    failed += 1
    console.error(`  FAIL  ${file}\n` + check.error.issues.slice(0, 8).map((i) => `        ${i.path.join('.')}: ${i.message}`).join('\n'))
    continue
  }
  const count = check.data.questions.length
  if (!COMMIT) {
    console.log(`  ok    ${file}: ${count} questions pass the schema (nothing written)`)
    continue
  }

  try {
    const figures = await uploadFigures(raw)
    const result = await importPaper(raw, supabase, { publish: PUBLISH })
    console.log(`  ok    ${file}: ${result.questionCount} questions, ${result.optionCount} options, ${result.solutionCount} solutions, ${figures} figures${result.replacedExisting ? ' (replaced)' : ''}`)
    for (const w of result.warnings) console.warn('        warning:', w)

    // Several site-wide readers look at question status alone, so the questions are drafts too: nothing reads them
    // until the Important questions section publishes them on purpose.
    const hide = await supabase.from('questions').update({ status: PUBLISH ? 'published' : 'draft' }).eq('set_id', result.setId)
    if (hide.error) throw new Error(`Could not set the questions' status: ${hide.error.message}`)

    // The section stands on its own: a question here never shares explanations with a past paper's copy of it (0025
    // shares through the fingerprint, both ways). The fingerprint is set again only when a body or answer is edited,
    // so clearing it after the import holds until the next import, which clears it again.
    const ids = ((await supabase.from('questions').select('id').eq('set_id', result.setId)).data ?? []).map((q) => q.id as string)
    const unlinkQuestions = await supabase.from('questions').update({ fingerprint: null, fingerprint_strict: null }).in('id', ids)
    if (unlinkQuestions.error) throw new Error(`Could not clear the fingerprints: ${unlinkQuestions.error.message}`)
    const unlinkSolutions = await supabase.from('solutions').update({ fingerprint: null }).in('question_id', ids)
    if (unlinkSolutions.error) throw new Error(`Could not clear the solutions' fingerprints: ${unlinkSolutions.error.message}`)
  } catch (error) {
    failed += 1
    console.error(`  FAIL  ${file}: ${(error as Error).message}`)
    if (error instanceof ImportError) for (const issue of error.issues.slice(0, 8)) console.error('        ' + issue)
  }
}
if (failed) process.exit(1)
