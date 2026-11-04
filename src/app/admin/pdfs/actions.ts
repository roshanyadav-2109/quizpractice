'use server'

import { revalidatePath } from 'next/cache'
import { getCurrentProfile } from '@/lib/supabase/server'
import { writeSetting } from '@/lib/settings'
import type { ActionState } from '@/app/admin/actions'

/** Turns PYQ PDF downloads on or off for everyone. Admins only. */
export async function setPdfDownloads(on: boolean): Promise<ActionState> {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') return { ok: false, error: 'Only an admin can change this.' }
  const error = await writeSetting('pdf_downloads', on)
  if (error) return { ok: false, error }
  revalidatePath('/admin/pdfs')
  return { ok: true }
}
