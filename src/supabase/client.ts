import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Offline mode disables all outbound Supabase cloud calls by default.
export const isOfflineMode = import.meta.env.VITE_OFFLINE_MODE !== 'false';

const supabaseUrl = isOfflineMode ? '' : import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = isOfflineMode ? '' : import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = Boolean(
  !isOfflineMode &&
    supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl !== 'https://your-project.supabase.co' &&
    supabaseAnonKey !== 'your-anon-key'
);

export let supabase: SupabaseClient | null = null;

if (isSupabaseConfigured) {
  try {
    supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  } catch (error) {
    console.error('Failed to initialize Supabase client:', error);
  }
}
