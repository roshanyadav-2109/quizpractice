import { readFile } from 'node:fs/promises'
import { createAdminClient } from '@/lib/supabase/admin'
import { resourcePath } from '@/lib/resources'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f-]{36}$/i

/** One study resource: an uploaded PDF, shown in the browser's own viewer; a linked one, sent on to its link. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return new Response('Not found', { status: 404 })
  const { data } = await createAdminClient().from('resources').select('title, url, file_name').eq('id', id).maybeSingle<{
    title: string
    url: string | null
    file_name: string | null
  }>()
  if (!data) return new Response('Not found', { status: 404 })
  if (!data.file_name && data.url) return Response.redirect(data.url, 302)
  try {
    const file = await readFile(resourcePath(id))
    const name = `${data.title.replace(/[^\w\- ]+/g, '').trim() || 'resource'}.pdf`
    return new Response(new Uint8Array(file), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(file.length),
        'Content-Disposition': `${new URL(request.url).searchParams.get('download') ? 'attachment' : 'inline'}; filename="${name}"`,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
