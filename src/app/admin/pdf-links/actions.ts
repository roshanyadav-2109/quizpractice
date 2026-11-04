'use server'

import { revalidatePath } from 'next/cache'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { PDF_NETWORKS, type PdfNetwork } from '@/lib/pdf/links'
import type { ActionState } from '@/app/admin/actions'

const UUID = /^[0-9a-f-]{36}$/i

function id(value: FormDataEntryValue | null): string | null {
  return typeof value === 'string' && UUID.test(value) ? value : null
}

/**
 * Sets the link a channel uses in the PDFs of one place: a branch, a branch's level, or a subject. Setting it again
 * for the same place replaces it. Admins only.
 */
export async function saveChannelLink(_previous: ActionState, form: FormData): Promise<ActionState> {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') return { ok: false, error: 'Only an admin can set the links.' }

  const network = String(form.get('network') ?? '') as PdfNetwork
  if (!PDF_NETWORKS.includes(network)) return { ok: false, error: 'Choose a channel.' }
  const url = String(form.get('url') ?? '').trim()
  if (!/^https:\/\/\S+$/.test(url)) return { ok: false, error: 'The link must start with https://' }

  const programId = id(form.get('program'))
  const levelId = programId ? id(form.get('level')) : null
  const subjectId = levelId ? id(form.get('subject')) : null

  const admin = createAdminClient()
  // One link per channel and place: the old one goes, the new one takes its place.
  let existing = admin.from('pdf_channel_links').delete().eq('network', network)
  existing = programId ? existing.eq('program_id', programId) : existing.is('program_id', null)
  existing = levelId ? existing.eq('level_id', levelId) : existing.is('level_id', null)
  existing = subjectId ? existing.eq('subject_id', subjectId) : existing.is('subject_id', null)
  const { error: removeError } = await existing
  if (removeError) return { ok: false, error: removeError.message }

  const { error } = await admin
    .from('pdf_channel_links')
    .insert({ network, url, program_id: programId, level_id: levelId, subject_id: subjectId })
  if (error) return { ok: false, error: error.message }
  revalidatePath('/admin/pdf-links')
  return { ok: true }
}

export async function deleteChannelLink(linkId: number): Promise<ActionState> {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') return { ok: false, error: 'Only an admin can remove links.' }
  const { error } = await createAdminClient().from('pdf_channel_links').delete().eq('id', linkId)
  if (error) return { ok: false, error: error.message }
  revalidatePath('/admin/pdf-links')
  return { ok: true }
}
