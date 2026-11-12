'use server'

import { rm } from 'node:fs/promises'
import { revalidatePath } from 'next/cache'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { resourcePath } from '@/lib/resources'
import type { ActionState } from '@/app/admin/actions'

/** Removes a study resource and its PDF. Admins only. */
export async function deleteResource(id: string): Promise<ActionState> {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') return { ok: false, error: 'Only an admin can remove resources.' }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: 'Unknown resource.' }
  const { error } = await createAdminClient().from('resources').delete().eq('id', id)
  if (error) return { ok: false, error: error.message }
  await rm(resourcePath(id), { force: true }).catch(() => undefined)
  revalidatePath('/admin/resources')
  return { ok: true }
}
