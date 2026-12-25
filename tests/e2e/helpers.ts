import { expect, type Locator, type Page } from '@playwright/test';

export const TEST_PASSWORD = 'tidy-e2e-password-123';

let sequence = 0;

/**
 * Throwaway addresses for test accounts. They use a reserved domain and unique
 * plus tags so repeated runs never collide. Accounts are not deleted because
 * that would require a service-role key, which this project deliberately avoids.
 */
export function uniqueEmail(prefix: string): string {
  sequence += 1;
  const stamp = `${Date.now()}-${process.pid}-${sequence}`;
  return `tidy-${prefix}-${stamp}@example.com`;
}

export type SupabaseEnv = { url: string; anonKey: string };

export function getSupabaseEnv(): SupabaseEnv {
  return {
    url: (process.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, ''),
    anonKey: (process.env.VITE_SUPABASE_ANON_KEY ?? '').trim(),
  };
}

export function hasSupabaseEnv(): boolean {
  const { url, anonKey } = getSupabaseEnv();
  return Boolean(url && anonKey);
}

export function requireSupabaseEnv(): SupabaseEnv {
  const env = getSupabaseEnv();
  if (!env.url || !env.anonKey) {
    throw new Error(
      'Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. Add them to .env.local (see README).',
    );
  }
  return env;
}

export type ApiSession = {
  email: string;
  password: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
};

type AuthResponseBody = {
  access_token?: string;
  refresh_token?: string;
  user?: { id?: string; email?: string };
  error_description?: string;
  msg?: string;
  message?: string;
  error_code?: string;
};

function authFailure(status: number, body: AuthResponseBody | null): Error {
  const reason =
    body?.error_description ?? body?.msg ?? body?.message ?? body?.error_code ?? 'unknown error';
  return new Error(`Supabase auth request failed (${status}): ${reason}`);
}

/** Creates an account through the same public auth API the app uses. */
export async function apiSignUp(
  email = uniqueEmail('user'),
  password = TEST_PASSWORD,
): Promise<ApiSession> {
  const { url, anonKey } = requireSupabaseEnv();
  const response = await fetch(`${url}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = (await response.json().catch(() => null)) as AuthResponseBody | null;
  if (!response.ok) throw authFailure(response.status, body);
  if (!body?.access_token || !body.refresh_token || !body.user?.id) {
    throw new Error(
      'Sign-up succeeded without a session. If email confirmation is enabled for the project, confirm the address through the emailed link before signing in.',
    );
  }
  return {
    email,
    password,
    userId: body.user.id,
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
  };
}

export async function apiSignIn(email: string, password: string): Promise<ApiSession> {
  const { url, anonKey } = requireSupabaseEnv();
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = (await response.json().catch(() => null)) as AuthResponseBody | null;
  if (!response.ok) throw authFailure(response.status, body);
  if (!body?.access_token || !body.refresh_token || !body.user?.id) {
    throw new Error('Sign-in response did not include a session.');
  }
  return {
    email,
    password,
    userId: body.user.id,
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
  };
}

export type RestResult = {
  status: number;
  ok: boolean;
  data: unknown;
  text: string;
};

/** Direct PostgREST request — deliberately bypasses the web UI. */
export async function restRequest(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    token?: string;
    body?: unknown;
    prefer?: string;
  } = {},
): Promise<RestResult> {
  const { url, anonKey } = requireSupabaseEnv();
  const headers: Record<string, string> = {
    apikey: anonKey,
    Accept: 'application/json',
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.prefer) headers.Prefer = options.prefer;
  const response = await fetch(`${url}/rest/v1/${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: response.status, ok: response.ok, data, text };
}

export function isDenied(result: RestResult): boolean {
  return result.status === 401 || result.status === 403;
}

export function returnedRows(result: RestResult): unknown[] {
  if (Array.isArray(result.data)) return result.data;
  if (result.data === null || result.data === undefined) return [];
  return [result.data];
}

/** True when a cross-user write/read was refused or silently matched zero rows. */
export function wasBlocked(result: RestResult): boolean {
  if (isDenied(result)) return true;
  return result.ok && returnedRows(result).length === 0;
}

/** Calls a PostgREST RPC directly with the caller's access token. */
export async function restRpc(
  name: string,
  session: Pick<ApiSession, 'accessToken'>,
  body: Record<string, unknown>,
): Promise<RestResult> {
  return restRequest(`rpc/${name}`, {
    method: 'POST',
    token: session.accessToken,
    body,
  });
}

export async function apiCreateList(
  session: ApiSession,
  name: string,
): Promise<{ id: string; name: string }> {
  const result = await restRequest('lists', {
    method: 'POST',
    token: session.accessToken,
    body: { name },
    prefer: 'return=representation',
  });
  const [row] = returnedRows(result) as Array<{ id?: string; name?: string }>;
  if (result.status !== 201 || !row?.id) {
    throw new Error(
      `Could not create list via REST (status ${result.status}). Is the latest migration applied?`,
    );
  }
  return { id: row.id, name: row.name ?? name };
}

export async function apiCreateItem(
  session: ApiSession,
  listId: string,
  text: string,
): Promise<{ id: string; text: string; done: boolean; list_id: string }> {
  const result = await restRequest('items', {
    method: 'POST',
    token: session.accessToken,
    body: { list_id: listId, text },
    prefer: 'return=representation',
  });
  const [row] = returnedRows(result) as Array<{
    id?: string;
    text?: string;
    done?: boolean;
    list_id?: string;
  }>;
  if (result.status !== 201 || !row?.id) {
    throw new Error(`Could not create item via REST (status ${result.status}).`);
  }
  return {
    id: row.id,
    text: row.text ?? text,
    done: row.done ?? false,
    list_id: row.list_id ?? listId,
  };
}

export async function apiGetRow(
  session: ApiSession,
  table: 'lists' | 'items',
  id: string,
): Promise<Record<string, unknown> | null> {
  const result = await restRequest(
    `${table}?select=*&id=eq.${encodeURIComponent(id)}`,
    { token: session.accessToken },
  );
  if (result.status !== 200 && result.status !== 206) {
    throw new Error(`GET ${table} failed with status ${result.status}`);
  }
  const [row] = returnedRows(result) as Array<Record<string, unknown>>;
  return row ?? null;
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

export function sidebar(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Your lists and account' });
}

export function toDoRegion(page: Page): Locator {
  return page.getByRole('region', { name: 'To do' });
}

export function doneRegion(page: Page): Locator {
  return page.getByRole('region', { name: 'Done' });
}

export function sidebarListLink(page: Page, listName: string): Locator {
  return sidebar(page).getByRole('link', { name: new RegExp(escapeRegExp(listName)) });
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function signUpThroughUi(
  page: Page,
  email: string,
  password = TEST_PASSWORD,
): Promise<void> {
  await page.goto('/signup');
  await expect(page.getByRole('heading', { name: 'Create your Tidy account' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(sidebar(page).getByRole('heading', { name: 'Your lists' })).toBeVisible();
}

export async function logInThroughUi(
  page: Page,
  email: string,
  password = TEST_PASSWORD,
): Promise<void> {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();
  await submitLogin(page, email, password);
}

export async function submitLogin(
  page: Page,
  email: string,
  password = TEST_PASSWORD,
): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(sidebar(page).getByRole('heading', { name: 'Your lists' })).toBeVisible();
}

export async function logOutThroughUi(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
}

export async function createListThroughUi(page: Page, name: string): Promise<string> {
  await page.getByLabel('New list').fill(name);
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  return new URL(page.url()).pathname.split('/').pop() as string;
}

export async function addItemThroughUi(
  page: Page,
  text: string,
  dueDate?: string,
): Promise<void> {
  const input = page.getByRole('textbox', { name: 'Add an item' });
  await input.fill(text);
  if (dueDate) {
    await page.getByLabel('Due date (optional)').fill(dueDate);
  }
  await input.press('Enter');
  await expect(input).toHaveValue('');
  if (dueDate) {
    await expect(page.getByLabel('Due date (optional)')).toHaveValue('');
  }
}

export function itemRow(page: Page, text: string): Locator {
  return page.locator('.item-row').filter({
    has: page.locator('.item-text', { hasText: new RegExp(`^${escapeRegExp(text)}$`) }),
  });
}

export function filterButton(page: Page, label: 'All' | 'To do' | 'Done'): Locator {
  return page
    .getByRole('group', { name: 'Filter items' })
    .getByRole('button', { name: new RegExp(`^${escapeRegExp(label)}`) });
}

/** Local calendar date (YYYY-MM-DD) `days` from today, matching the app's dates. */
export function isoDateOffset(days: number): string {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The app's short date label ("Dec 24" or "Dec 24, 2027") for `days` from today. */
export function shortDateOffset(days: number): string {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

export async function noHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
}
