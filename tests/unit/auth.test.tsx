import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fake } from './fakeSupabase';

vi.mock('../../src/lib/env', () => ({
  isSupabaseConfigured: true,
  supabaseUrl: 'https://test.supabase.co',
  supabaseAnonKey: 'test-anon-key',
  MISSING_CONFIG_MESSAGE: 'Missing Supabase configuration.',
}));

vi.mock('../../src/lib/supabase', async () => {
  const module = await import('./fakeSupabase');
  return { supabase: module.fake };
});

import { App } from '../../src/App';

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  return render(<App />);
}

const EMAIL = 'ada@example.com';
const PASSWORD = 'correct-horse';

describe('authentication screens and guards', () => {
  beforeEach(() => {
    fake.reset();
  });

  it('redirects signed-out visitors from protected pages to login without touching list data', async () => {
    renderAt('/lists/super-private-id?view=all');

    expect(
      await screen.findByRole('heading', { name: 'Log in to Tidy' }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');
    expect(fake.dataCalls).toHaveLength(0);
    expect(screen.queryByText(/super-private-id/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your lists' })).not.toBeInTheDocument();
  });

  it('also guards the home route', async () => {
    renderAt('/');
    expect(
      await screen.findByRole('heading', { name: 'Log in to Tidy' }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');
    expect(fake.dataCalls).toHaveLength(0);
  });

  it('shows clear validation errors, then a generic message for wrong credentials, then logs in', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    const user = userEvent.setup();
    renderAt('/login');

    const submit = await screen.findByRole('button', { name: 'Log in' });
    const emailInput = screen.getByLabelText('Email');
    const passwordInput = screen.getByLabelText('Password');

    await user.click(submit);
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(emailInput).toHaveFocus();

    await user.type(emailInput, 'not-an-email');
    await user.type(passwordInput, 'wrong-password');
    await user.click(submit);
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(fake.session).toBeNull();

    await user.clear(emailInput);
    await user.type(emailInput, '  ADA@Example.com ');
    await user.click(submit);
    expect(
      await screen.findByText('Incorrect email or password. Please try again.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(passwordInput).toHaveFocus());
    expect(fake.session).toBeNull();
    expect(screen.queryByText('wrong-password')).not.toBeInTheDocument();

    await user.clear(passwordInput);
    await user.type(passwordInput, PASSWORD);
    await user.click(submit);

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(
      await screen.findByRole('heading', { name: 'Your lists' }),
    ).toBeInTheDocument();
    expect(fake.session?.user.email).toBe(EMAIL);
    expect(fake.dataCalls[0]).toMatchObject({
      table: 'lists',
      action: 'select',
      columns: expect.stringContaining('user_id'),
    });
    expect(fake.dataCalls[0].columns).toContain('list_shares');
  });

  it('returns the visitor to the protected page they originally asked for after login', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    const user = userEvent.setup();
    renderAt('/lists/list-that-does-not-exist?tab=open');

    await screen.findByRole('heading', { name: 'Log in to Tidy' });
    await user.type(screen.getByLabelText('Email'), EMAIL);
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(
      await screen.findByRole('heading', { name: 'We couldn’t find that list.' }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/lists/list-that-does-not-exist');
    expect(window.location.search).toBe('?tab=open');
  });

  it('validates the signup form inline and creates an account', async () => {
    const user = userEvent.setup();
    renderAt('/signup');

    expect(
      await screen.findByRole('heading', { name: 'Create your Tidy account' }),
    ).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: 'Create account' });
    const emailInput = screen.getByLabelText('Email');
    const passwordInput = screen.getByLabelText('Password');
    const confirmInput = screen.getByLabelText('Confirm password');

    await user.click(submit);
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Choose a password.')).toBeInTheDocument();
    expect(screen.getByText('Re-enter your password.')).toBeInTheDocument();
    expect(emailInput).toHaveFocus();

    await user.type(emailInput, 'new.user@example.com');
    await user.type(passwordInput, 'short');
    await user.type(confirmInput, 'short');
    await user.click(submit);
    expect(await screen.findByText('Use at least 8 characters.')).toBeInTheDocument();
    expect(screen.queryByText('Re-enter your password.')).not.toBeInTheDocument();

    await user.clear(passwordInput);
    await user.type(passwordInput, 'longenough');
    await user.clear(confirmInput);
    await user.type(confirmInput, 'different');
    await user.click(submit);
    expect(await screen.findByText('Passwords don’t match.')).toBeInTheDocument();

    await user.clear(confirmInput);
    await user.type(confirmInput, 'longenough');
    await user.click(submit);

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(
      await screen.findByRole('heading', { name: 'Your lists' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('new.user@example.com')).toBeInTheDocument();
    expect(fake.session?.user.email).toBe('new.user@example.com');
    expect([...fake.users.values()].map((entry) => entry.email)).toEqual([
      'new.user@example.com',
    ]);
  });

  it('explains duplicate signups and links to login with the email prefilled', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    const user = userEvent.setup();
    renderAt('/signup');

    await screen.findByRole('heading', { name: 'Create your Tidy account' });
    await user.type(screen.getByLabelText('Email'), '  ADA@example.com ');
    await user.type(screen.getByLabelText('Password'), 'another-pass');
    await user.type(screen.getByLabelText('Confirm password'), 'another-pass');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByText(
        'An account with this email already exists. Try logging in instead.',
      ),
    ).toBeInTheDocument();
    expect(fake.users.size).toBe(1);
    expect(fake.session).toBeNull();

    await user.click(screen.getByRole('link', { name: 'Log in instead' }));
    expect(
      await screen.findByRole('heading', { name: 'Log in to Tidy' }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');
    expect(screen.getByLabelText('Email')).toHaveValue(EMAIL);
  });

  it('restores a saved session on refresh and keeps data available from a fresh browser', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    const list = fake.seedList(EMAIL, 'Weekend');
    fake.seedItem(EMAIL, list.id, 'Book the car');
    fake.setSessionFor(EMAIL);
    const user = userEvent.setup();

    const firstLoad = renderAt(`/lists/${list.id}`);
    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();
    expect(await screen.findByText('Book the car')).toBeInTheDocument();
    expect(fake.dataCalls.some((call) => call.table === 'lists')).toBe(true);

    // Simulate a page refresh: React state is gone but the browser keeps its session.
    firstLoad.unmount();
    const refreshed = renderAt(`/lists/${list.id}`);
    expect(await screen.findByText('Book the car')).toBeInTheDocument();
    expect(window.location.pathname).toBe(`/lists/${list.id}`);
    refreshed.unmount();

    // Simulate another browser/device: no local session, same server-side account.
    fake.session = null;
    const callsBeforeLogin = fake.dataCalls.length;
    renderAt(`/lists/${list.id}`);
    await screen.findByRole('heading', { name: 'Log in to Tidy' });
    expect(fake.dataCalls).toHaveLength(callsBeforeLogin);

    await user.type(screen.getByLabelText('Email'), EMAIL);
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();
    expect(await screen.findByText('Book the car')).toBeInTheDocument();
    expect(window.location.pathname).toBe(`/lists/${list.id}`);
  });

  it('logs out, hides private data, and clears the local session even if the server is unreachable', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    fake.setSessionFor(EMAIL);
    fake.seedList(EMAIL, 'Persisted list');
    const user = userEvent.setup();
    renderAt('/');

    expect(
      (await screen.findAllByRole('link', { name: /Persisted list/ })).length,
    ).toBeGreaterThan(0);

    fake.queueAuthError('signOut', {
      name: 'AuthRetryableFetchError',
      message: 'Failed to fetch',
      status: 0,
    });
    await user.click(screen.getByRole('button', { name: 'Log out' }));

    expect(
      await screen.findByRole('heading', { name: 'Log in to Tidy' }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');
    expect(fake.session).toBeNull();
    expect(screen.queryByText('Persisted list')).not.toBeInTheDocument();
  });
});
