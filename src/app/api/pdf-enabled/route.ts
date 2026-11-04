import { pdfDownloadsOn } from '@/lib/settings'

/** Whether PYQ PDFs can be downloaded right now (Admin > PDF downloads): the PDF icons show only when they can. */
export const dynamic = 'force-dynamic'

export async function GET() {
  return Response.json({ on: await pdfDownloadsOn() }, { headers: { 'Cache-Control': 'no-store' } })
}
