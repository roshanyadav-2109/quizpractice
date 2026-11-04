import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Switches the admin flips without a deploy (site_settings, migration 0077). Each server copy remembers a value for
 * 20 seconds, so a busy page does not ask the database each time; a switch takes effect within that.
 */
const HOLD_MS = 20_000
const held = new Map<string, { value: unknown; until: number }>()

async function read(key: string): Promise<unknown> {
  const cached = held.get(key)
  if (cached && cached.until > Date.now()) return cached.value
  const { data, error } = await createAdminClient().from('site_settings').select('value').eq('key', key).maybeSingle()
  if (error) {
    console.error(`site_settings ${key}: ${error.message}`)
    return undefined
  }
  const value = (data as { value: unknown } | null)?.value
  held.set(key, { value, until: Date.now() + HOLD_MS })
  return value
}

export async function writeSetting(key: string, value: unknown): Promise<string | null> {
  const { error } = await createAdminClient()
    .from('site_settings')
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
  held.delete(key)
  return error ? error.message : null
}

/** Whether PYQ PDFs can be downloaded. On unless the admin has turned it off. */
export async function pdfDownloadsOn(): Promise<boolean> {
  return (await read('pdf_downloads')) !== false
}
