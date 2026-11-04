import { headers } from 'next/headers'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getSeoCatalogue } from '@/lib/seo/catalogue'
import { getSetContext } from '@/lib/queries'
import { shortName, sittingDate } from '@/lib/seo/names'
import { openSet, refusal, requestIp } from '@/lib/access'
import { isPdfExam, redactEmail } from '@/lib/pdf/brand'
import { linksForPaper } from '@/lib/pdf/links'
import { basePdf, contentKey, stamp } from '@/lib/pdf/render'
import { pdfDownloadsOn } from '@/lib/settings'

/**
 * A PYQ paper as a PDF, for a signed-in student: every question with its correct option marked and a link to its
 * solution on the site, and at the foot of each page whose copy it is.
 *
 * A download counts as opening the paper (open_set), so the paper limits and the scraper checks apply as on the
 * site; on top of that an account gets at most PDF_DAILY_LIMIT PDFs a day. Every download is recorded in
 * pdf_downloads (migration 0076) for Admin > PDF downloads. Not for OPPE papers.
 */
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const PDF_DAILY_LIMIT = 30

type Params = Promise<{ setId: string }>

function fail(status: number, title: string, message: string) {
  return Response.json({ title, message }, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function GET(_request: Request, { params }: { params: Params }) {
  const { setId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(setId)) return fail(404, 'Not found', 'There is no such paper.')

  if (!(await pdfDownloadsOn())) return fail(403, 'PDFs are off', 'PDF downloads are turned off for now. You can still practise this paper on the site.')

  const profile = await getCurrentProfile()
  if (!profile) return fail(401, 'Sign in to download', 'Sign in with Google to download this paper as a PDF.')

  const paper = (await getSeoCatalogue()).paperBySetId.get(setId)
  if (!paper || !isPdfExam(paper.examType.slug)) return fail(404, 'No PDF', 'This paper has no PDF.')

  const admin = createAdminClient()
  const since = new Date(Date.now() - 24 * 3600_000).toISOString()
  const { count } = await admin
    .from('pdf_downloads')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', profile.id)
    .gte('created_at', since)
  if ((count ?? 0) >= PDF_DAILY_LIMIT) {
    return fail(429, 'That is a lot of PDFs today', `Each account can download ${PDF_DAILY_LIMIT} PDFs a day. Try again tomorrow, or practise this paper on the site.`)
  }

  const opened = await openSet(setId, profile.id)
  if (!opened.allowed) {
    const refused = refusal(opened)
    return fail(refused.status, refused.title, refused.message)
  }

  const context = await getSetContext(setId, { includeAnswers: true })
  if (!context || context.questions.length === 0) return fail(404, 'No PDF', 'This paper has no questions yet.')

  let pdf: Uint8Array
  try {
    // The channel links are part of what is printed: a new link set in admin makes a new PDF.
    const links = await linksForPaper({ programId: paper.program.id, levelId: paper.level.id, subjectId: paper.subject.id })
    const key = contentKey(setId, { paper, questions: context.questions, links })
    const base = await basePdf(setId, key)
    const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date())
    pdf = await stamp(base, `Downloaded by ${redactEmail(profile.email)} on ${day}`)
  } catch (error) {
    console.error(`pdf ${setId}: ${error instanceof Error ? error.message : String(error)}`)
    return fail(503, 'Please try again', 'The PDF could not be made just now. Try again in a minute.')
  }

  const request = await headers()
  const { error } = await admin.from('pdf_downloads').insert({
    user_id: profile.id,
    set_id: setId,
    email: profile.email,
    ip: await requestIp(),
    user_agent: request.get('user-agent')?.slice(0, 300) ?? null,
  })
  if (error) console.error(`pdf_downloads insert: ${error.message}`)

  const name = `${shortName(paper.subject)} ${paper.examType.name} ${sittingDate(paper.sessionDate)}${paper.setsInSitting > 1 ? ` Set ${paper.setCode}` : ''}`
  const file = `${name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}-Quiz-Space.pdf`
  return new Response(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      // The size up front: the browser can show how far it has got, and nothing between here and it has to guess.
      'Content-Length': String(pdf.byteLength),
      // Already compressed inside; compressing it again on the way only delays the first bytes.
      'Content-Encoding': 'identity',
      'Content-Disposition': `attachment; filename="${file}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}
