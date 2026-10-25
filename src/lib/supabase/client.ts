'use client'

import { createBrowserClient } from '@supabase/ssr'
import { publicEnv, SUPABASE_AUTH_COOKIE } from '@/lib/env'

/** Supabase client for client components. Runs as the signed-in user. */
export function createClient() {
  return createBrowserClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, { cookieOptions: { name: SUPABASE_AUTH_COOKIE } })
}
