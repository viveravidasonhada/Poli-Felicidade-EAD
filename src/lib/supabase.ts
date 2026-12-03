/// <reference types="vite/client" />
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const cleanViteEnv = (value?: string) =>
  typeof value === 'string' ? value.trim().replace(/^["']+|["']+$/g, '').trim() : '';

const rawUrl = cleanViteEnv(import.meta.env.VITE_SUPABASE_URL).replace(/\/+$/, '');
const rawKey = cleanViteEnv(import.meta.env.VITE_SUPABASE_ANON_KEY);

export const isSupabaseConfigured = Boolean(
  rawUrl &&
  !rawUrl.includes('placeholder') &&
  rawKey &&
  !rawKey.includes('placeholder')
);

const supabaseUrl = isSupabaseConfigured ? rawUrl : 'https://placeholder-project.supabase.co';
const supabaseAnonKey = isSupabaseConfigured ? rawKey : 'placeholder-anon-key';

let supabaseInstance: SupabaseClient | null = null;

export const getClientSupabase = (): SupabaseClient => {
  if (!supabaseInstance) {
    supabaseInstance = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: isSupabaseConfigured,
        detectSessionInUrl: true,
      },
    });
  }
  return supabaseInstance;
};

export const supabase = getClientSupabase();
