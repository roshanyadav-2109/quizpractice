import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { supabaseAnonKey, supabaseServerUrl } from '@/lib/env'

/**
 * A Supabase client with no session attached.
 *
 * Deliberately separate from the cookie-bound client in `server.ts`: anything
 * read through this one is identical for every visitor, which is what makes it
 * safe to cache. Never read user-scoped data with it — RLS would simply return
 * the anonymous view, and caching a per-user result here would serve one
 * person's rows to everybody.
 */
export const publicClient = createClient(supabaseServerUrl(), supabaseAnonKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
})

export { memoise } from '@/lib/memoise'
