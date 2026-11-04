import { getSeoCatalogue } from '@/lib/seo/catalogue'
import { isPdfExam } from '@/lib/pdf/brand'
import { fromThisServer } from '@/lib/pdf/local'

export const dynamic = 'force-dynamic'

/**
 * Every paper that has a PDF, for the run that draws them all ahead of any download (deploy/vps/pdf/make-all.py; one
 * paper at a time is /api/pdf-prepare/<set>). Only for this server itself (src/lib/pdf/local.ts).
 */
export async function GET(request: Request) {
  if (!fromThisServer(request)) return new Response('Not found', { status: 404 })
  const { papers } = await getSeoCatalogue()
  const setIds = papers.filter((paper) => isPdfExam(paper.examType.slug)).map((paper) => paper.setId)
  return Response.json({ setIds }, { headers: { 'Cache-Control': 'no-store' } })
}
