import { test, expect } from '@playwright/test';

// These checks target the deployed Vercel site (set E2E_BASE_URL). They are
// skipped for local runs because Vite's preview server does not run the
// serverless function or apply vercel.json headers/rewrites.

const deployedBaseUrl = (process.env.E2E_BASE_URL ?? '').trim();

test.describe('deployed site smoke checks', () => {
  test.skip(
    !deployedBaseUrl,
    'Set E2E_BASE_URL to the deployed https://…vercel.app URL to run deployment checks.',
  );

  test('serves deep links as the SPA with the documented security headers', async ({
    request,
  }) => {
    const home = await request.get('/');
    expect(home.status()).toBe(200);
    const headers = home.headers();

    const csp = headers['content-security-policy'] ?? '';
    for (const directive of [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      'upgrade-insecure-requests',
    ]) {
      expect(csp, `CSP should include: ${directive}`).toContain(directive);
    }
    expect(headers['strict-transport-security']).toContain('max-age=');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy']).toContain('camera=()');
    expect(headers['permissions-policy']).toContain('microphone=()');
    expect(headers['cross-origin-opener-policy']).toBe('same-origin');

    // Deep links must return the app shell (not a 404) for client-side routing.
    const deepLink = await request.get('/lists/deep-link-check');
    expect(deepLink.status()).toBe(200);
    expect(deepLink.headers()['content-type']).toContain('text/html');
    expect(await deepLink.text()).toContain('<div id="root"></div>');

    // API paths must not be swallowed by the SPA rewrite.
    const missingApi = await request.get('/api/does-not-exist');
    expect(missingApi.status()).toBe(404);
  });

  test('the daily keep-alive endpoint is live and calls the Supabase keepalive RPC', async ({
    request,
  }) => {
    const response = await request.get('/api/keepalive');
    const body = (await response.json()) as {
      ok?: boolean;
      checkedAt?: string;
      upstreamStatus?: number;
      error?: string;
    };
    expect(
      response.status(),
      `keepalive failed: ${JSON.stringify(body)}`,
    ).toBe(200);
    expect(body.ok).toBe(true);
    expect(typeof body.checkedAt).toBe('string');
    expect(Number.isNaN(Date.parse(body.checkedAt ?? ''))).toBe(false);
    expect(response.headers()['cache-control']).toContain('no-store');

    const post = await request.post('/api/keepalive');
    expect(post.status()).toBe(405);
    expect(post.headers()['allow']).toBe('GET');
    expect(await post.json()).toEqual({ ok: false, error: 'Method not allowed' });
  });
});
