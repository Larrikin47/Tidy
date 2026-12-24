/**
 * Daily keep-alive for the free Supabase tier.
 *
 * Vercel Cron calls this once a day. It invokes a tiny RPC that runs a real
 * Postgres query but exposes no user data, so the project registers activity
 * and is not paused after seven idle days. Only the public anon key is used;
 * the function lives in supabase/migrations/0001_init.sql and is granted to
 * the anon role for exactly this purpose.
 */

type KeepaliveRequest = {
  method?: string;
};

type KeepaliveResponse = {
  setHeader(name: string, value: string): unknown;
  status(code: number): KeepaliveResponse;
  json(body: unknown): unknown;
};

export default async function handler(
  request: KeepaliveRequest,
  response: KeepaliveResponse,
) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    response.setHeader('Cache-Control', 'no-store');
    return response.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const supabaseUrl =
    process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const anonKey =
    process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

  response.setHeader('Cache-Control', 'no-store');

  if (!supabaseUrl || !anonKey) {
    return response
      .status(503)
      .json({ ok: false, error: 'Supabase environment variables are not configured.' });
  }

  const headers: Record<string, string> = {
    apikey: anonKey,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  // Legacy anon keys are JWTs; newer publishable keys are opaque strings and
  // only belong in the apikey header.
  if (anonKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${anonKey}`;
  }

  try {
    const target = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/keepalive`;
    const upstream = await fetch(target, {
      method: 'POST',
      headers,
      body: '{}',
      cache: 'no-store',
    });

    if (!upstream.ok) {
      return response.status(502).json({ ok: false, upstreamStatus: upstream.status });
    }

    return response.status(200).json({ ok: true, checkedAt: new Date().toISOString() });
  } catch {
    return response.status(502).json({ ok: false, error: 'Keep-alive request failed.' });
  }
}
