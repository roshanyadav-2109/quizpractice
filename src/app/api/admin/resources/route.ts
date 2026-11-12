import { mkdir, writeFile } from 'node:fs/promises'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { MAX_RESOURCE_BYTES, resourcePath, resourcesDir } from '@/lib/resources'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f-]{36}$/i

function fail(error: string, status = 400) {
  return Response.json({ ok: false, error }, { status })
}

/**
 * Adds a study resource (Admin > Resources): a subject, an exam or every exam, a title, and a PDF or a link. A route
 * rather than a server action, so a PDF of tens of megabytes is not held to a server action's body limit. Admins only.
 */
export async function POST(request: Request) {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') return fail('Only an admin can add resources.', 403)

  const form = await request.formData()
  const subjectId = String(form.get('subject') ?? '')
  if (!UUID.test(subjectId)) return fail('Choose a subject.')
  const examRaw = String(form.get('exam') ?? '')
  const examId = UUID.test(examRaw) ? examRaw : null
  const title = String(form.get('title') ?? '').trim()
  if (!title || title.length > 200) return fail('Give it a title.')
  const url = String(form.get('url') ?? '').trim()
  const kindRaw = String(form.get('kind') ?? '')
  const kind = ['pdf', 'sheet', 'colab', 'drive', 'file'].includes(kindRaw) ? kindRaw : null
  const file = form.get('file')
  const hasFile = file instanceof File && file.size > 0

  if (!hasFile && !url) return fail('Attach a PDF or give a link.')
  if (hasFile && url) return fail('Attach a PDF or give a link, not both.')
  if (url && !/^https:\/\/\S+$/.test(url)) return fail('The link must start with https://')

  let bytes: Buffer | null = null
  if (hasFile) {
    if (file.size > MAX_RESOURCE_BYTES) return fail('The PDF is larger than 40 MB.')
    bytes = Buffer.from(await file.arrayBuffer())
    if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return fail('That file is not a PDF.')
  }

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('resources')
    .insert({
      subject_id: subjectId,
      exam_type_id: examId,
      title,
      url: bytes ? null : url,
      kind: bytes ? null : kind,
      file_name: bytes ? (file as File).name.slice(0, 200) : null,
      file_bytes: bytes ? bytes.length : null,
      created_by: profile.id,
    })
    .select('id')
    .single<{ id: string }>()
  if (error || !data) return fail(error?.message ?? 'Could not save it.', 500)

  if (bytes) {
    try {
      await mkdir(resourcesDir(), { recursive: true })
      await writeFile(resourcePath(data.id), bytes)
    } catch (cause) {
      await admin.from('resources').delete().eq('id', data.id)
      return fail(`Could not store the PDF: ${(cause as Error).message}`, 500)
    }
  }
  return Response.json({ ok: true, id: data.id })
}
