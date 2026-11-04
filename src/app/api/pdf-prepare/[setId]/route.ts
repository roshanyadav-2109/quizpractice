import { stat } from 'node:fs/promises'
import path from 'node:path'
import { getSeoCatalogue } from '@/lib/seo/catalogue'
import { getSetContext } from '@/lib/queries'
import { isPdfExam } from '@/lib/pdf/brand'
import { linksForPaper } from '@/lib/pdf/links'
import { fromThisServer } from '@/lib/pdf/local'
import { basePdf, cacheDir, contentKey } from '@/lib/pdf/render'

export const dynamic = 'force-dynamic'

type Params = Promise<{ setId: string }>

/**
 * Draws one paper's PDF ahead of any download and keeps it where a download looks for it, so no student waits for
 * a paper to be drawn (deploy/vps/pdf/make-all.py calls this for every paper). A paper already drawn with the same
 * content is left as it is. Only for this server itself (src/lib/pdf/local.ts).
 */
export async function POST(request: Request, { params }: { params: Params }) {
  if (!fromThisServer(request)) return new Response('Not found', { status: 404 })
  const { setId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(setId)) return Response.json({ setId, result: 'not-a-paper' }, { status: 404 })

  const paper = (await getSeoCatalogue()).paperBySetId.get(setId)
  if (!paper || !isPdfExam(paper.examType.slug)) return Response.json({ setId, result: 'no-pdf' })
  const context = await getSetContext(setId, { includeAnswers: true })
  if (!context || context.questions.length === 0) return Response.json({ setId, result: 'no-questions' })

  // Named exactly as GET /api/pdf/[setId] names the copy it looks for, so a download finds this one.
  const links = await linksForPaper({ programId: paper.program.id, levelId: paper.level.id, subjectId: paper.subject.id })
  const key = contentKey(setId, { paper, questions: context.questions, links })
  const had = await stat(path.join(cacheDir(), `${key}.pdf`)).then(
    () => true,
    () => false,
  )
  const started = Date.now()
  try {
    const pdf = await basePdf(setId, key)
    return Response.json({ setId, result: had ? 'already' : 'made', key, bytes: pdf.byteLength, ms: Date.now() - started })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return Response.json({ setId, result: 'failed', error: message.slice(0, 500) }, { status: 500 })
  }
}
