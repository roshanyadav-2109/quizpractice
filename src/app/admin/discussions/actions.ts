'use server'

import { revalidatePath } from 'next/cache'
import { createClient, requireStaff } from '@/lib/supabase/server'
import type { ActionState } from '@/app/admin/actions'

/**
 * Takes a comment out of the discussion, or puts it back. Soft: the row stays
 * (and stays in the admin list), it is only hidden from students. Runs as the
 * signed-in staff member, so RLS is still the backstop.
 */
export async function setDiscussionRemoved(id: string, removed: boolean): Promise<ActionState> {
  try {
    await requireStaff()
  } catch {
    return { ok: false, error: 'You need a contributor or admin account.' }
  }
  const supabase = await createClient()
  const { error } = await supabase.from('discussions').update({ is_deleted: removed }).eq('id', id)
  if (error) return { ok: false, error: error.message }
  revalidatePath('/admin/discussions')
  return { ok: true }
}
