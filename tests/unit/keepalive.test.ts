// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/keepalive';

function createResponse() {
  const headers: Record<string, string> = {};
  const response = {
    headers,
    statusCode: 0,
    body: null as unknown,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return response;
    },
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(body: unknown) {
      response.body = body;
      return response;
    },
  };
  return response;
}

describe('keepalive serverless function', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co/');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_demo');
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_ANON_KEY', '');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('rejects non-GET methods', async () => {
    const response = createResponse();
    await handler({ method: 'POST' }, response);
    expect(response.statusCode).toBe(405);
    expect(response.headers.allow).toBe('GET');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports missing configuration without calling upstream', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    const response = createResponse();
    await handler({ method: 'GET' }, response);
    expect(response.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls the keepalive RPC with the public key and reports success', async () => {
    fetchMock.mockResolvedValue(new Response('true', { status: 200 }));
    const response = createResponse();

    await handler({ method: 'GET' }, response);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://demo.supabase.co/rest/v1/rpc/keepalive');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{}');
    expect(init.headers).toMatchObject({
      apikey: 'sb_publishable_demo',
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
    // Opaque publishable keys are not sent as bearer tokens.
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ ok: true });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('adds a bearer header for legacy JWT anon keys', async () => {
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'eyJhbGciOiJIUzI1NiJ9.legacy.signature');
    fetchMock.mockResolvedValue(new Response('true', { status: 200 }));
    const response = createResponse();

    await handler({ method: 'GET' }, response);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer eyJhbGciOiJIUzI1NiJ9.legacy.signature',
    );
    expect(response.statusCode).toBe(200);
  });

  it('falls back to unprefixed Supabase environment names', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.stubEnv('SUPABASE_URL', 'https://fallback.supabase.co');
    vi.stubEnv('SUPABASE_ANON_KEY', 'fallback-anon-key');
    fetchMock.mockResolvedValue(new Response('true', { status: 200 }));
    const response = createResponse();

    await handler({ method: 'GET' }, response);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://fallback.supabase.co/rest/v1/rpc/keepalive',
    );
    expect(response.statusCode).toBe(200);
  });

  it('surfaces upstream failures as 502', async () => {
    fetchMock.mockResolvedValue(new Response('nope', { status: 401 }));
    const response = createResponse();

    await handler({ method: 'GET' }, response);

    expect(response.statusCode).toBe(502);
    expect(response.body).toEqual({ ok: false, upstreamStatus: 401 });
  });

  it('surfaces network failures as 502', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const response = createResponse();

    await handler({ method: 'GET' }, response);

    expect(response.statusCode).toBe(502);
    expect(response.body).toEqual({ ok: false, error: 'Keep-alive request failed.' });
  });
});
