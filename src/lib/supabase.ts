import { createClient } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from './env';

/**
 * Browser Supabase client.
 *
 * Only the public anon key is used here. All authorization is enforced by
 * Postgres Row Level Security, so this client is safe to ship to browsers.
 * If configuration is missing we still create a harmless placeholder client;
 * <App /> shows a setup screen instead of mounting the app.
 */
export const supabase = createClient(
  isSupabaseConfigured ? supabaseUrl : 'http://localhost:54321',
  isSupabaseConfigured ? supabaseAnonKey : 'missing-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // Needed for email links (verification and password reset) that return
      // with session tokens in the URL fragment. Tokens are consumed by the
      // Supabase client and never rendered or logged by the app.
      detectSessionInUrl: true,
      flowType: 'implicit',
      storageKey: 'tidy-auth-session',
    },
  },
);
