/**
 * Supabase client for online play. Only Realtime (broadcast + presence) is used:
 * no tables, no auth. Without `NUXT_PUBLIC_SUPABASE_URL`/`NUXT_PUBLIC_SUPABASE_KEY`
 * the online pages show a hint and the rest of the app is unaffected.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null = null

export const useSupabase = () => {
  const config = useRuntimeConfig().public
  const url = String(config.supabaseUrl ?? '')
  const key = String(config.supabaseKey ?? '')
  const isConfigured = url.length > 0 && key.length > 0

  const getClient = (): SupabaseClient => {
    if (!isConfigured) throw new Error('Online-Modus ist nicht konfiguriert')
    client ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    return client
  }

  return { isConfigured, getClient }
}
