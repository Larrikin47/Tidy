import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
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
const FORBIDDEN_COPY =
  /supabase|mailer|autoconfirm|confirm email|confirmation email|project settings|provider settings|\bsettings\b|\bprovider\b|turn off|disable confirmation/i;

function expectNoProviderCopy() {
  expect(document.body.textContent ?? '').not.toMatch(FORBIDDEN_COPY);
}

async function fillSignup(
  user: ReturnType<typeof userEvent.setup>,
  email = EMAIL,
  password = PASSWORD,
) {
  await user.type(screen.getByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password', { exact: true }), password);
  await user.type(screen.getByLabelText('Confirm password'), password);
  await user.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('email confirmation-compatible sign-up and login', () => {
  beforeEach(() => {
    fake.reset();
    document.title = 'Tidy';
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('shows a calm check-email panel when sign-up returns no session, with resend and retry', async () => {
    fake.requireEmailConfirmation = true;
    const user = userEvent.setup();
    renderAt('/signup');

    expect(
      await screen.findByRole('heading', { name: 'Create your Tidy account' }),
    ).toBeInTheDocument();
    await fillSignup(user, 'New.User@Example.com', 'longenough');

    expect(
      await screen.findByRole('heading', { name: 'Check your email' }),
    ).toBeInTheDocument();
    expect(screen.getByText('new.user@example.com').tagName).toBe('STRONG');
    expect(screen.getByText(/We sent a link to/)).toHaveTextContent(
      'We sent a link to new.user@example.com. Open it to finish setting up your Tidy account.',
    );
    expectNoProviderCopy();

    expect(fake.session).toBeNull();
    expect(fake.users.get('user-1')).toMatchObject({
      email: 'new.user@example.com',
      confirmed: false,
    });
    const redirect = `${window.location.origin}/auth/confirm`;
    expect(fake.lastAuthCall('signUp')?.[0]).toEqual({
      email: 'new.user@example.com',
      password: 'longenough',
      options: { emailRedirectTo: redirect },
    });
    // No private app data is requested while waiting for email confirmation.
    expect(fake.dataCalls).toHaveLength(0);
    expect(screen.queryByRole('heading', { name: 'Your lists' })).not.toBeInTheDocument();

    // Resend delivers another link and confirms it in a status message.
    await user.click(screen.getByRole('button', { name: 'Resend email' }));
    const sent = await screen.findByText(
      'Email sent to new.user@example.com. Check your inbox for the new link.',
    );
    expect(sent.closest('.auth-notice')).toHaveAttribute('role', 'status');
    expect(fake.lastAuthCall('resend')?.[0]).toEqual({
      type: 'signup',
      email: 'new.user@example.com',
      options: { emailRedirectTo: redirect },
    });
    expectNoProviderCopy();

    // A failed resend surfaces a friendly message and does not lose the panel.
    fake.queueAuthError('resend', {
      name: 'AuthApiError',
      message: 'email rate limit exceeded',
      status: 429,
    });
    await user.click(screen.getByRole('button', { name: 'Resend email' }));
    const failed = await screen.findByText(
      'Too many attempts. Please wait a moment and try again.',
    );
    expect(failed.closest('.auth-notice')).toHaveAttribute('role', 'alert');
    expect(
      screen.getByRole('heading', { name: 'Check your email' }),
    ).toBeInTheDocument();

    // Going back lets the visitor edit the address; fields are usable again.
    await user.click(screen.getByRole('button', { name: 'Use a different email' }));
    expect(
      await screen.findByRole('heading', { name: 'Create your Tidy account' }),
    ).toBeInTheDocument();
    const emailInput = screen.getByLabelText('Email');
    expect(emailInput).toHaveValue('New.User@Example.com');
    await waitFor(() => expect(emailInput).toHaveFocus());
    expect(screen.getByLabelText('Password', { exact: true })).toHaveValue('');
    expect(screen.getByLabelText('Confirm password')).toHaveValue('');
    expect(screen.queryByText('Too many attempts. Please wait a moment and try again.')).not.toBeInTheDocument();
  });

  it('links from the check-email panel to login with the address prefilled', async () => {
    fake.requireEmailConfirmation = true;
    const user = userEvent.setup();
    renderAt('/signup');

    await screen.findByRole('heading', { name: 'Create your Tidy account' });
    await fillSignup(user, EMAIL);

    await screen.findByRole('heading', { name: 'Check your email' });
    await user.click(screen.getByRole('link', { name: 'Log in' }));

    expect(
      await screen.findByRole('heading', { name: 'Log in to Tidy' }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');
    expect(screen.getByLabelText('Email')).toHaveValue(EMAIL);
    expectNoProviderCopy();
  });

  it('explains an unconfirmed login, offers a resend, and clears the help when edited', async () => {
    fake.seedUnconfirmedUser(EMAIL, PASSWORD);
    const user = userEvent.setup();
    renderAt('/login');

    await screen.findByRole('heading', { name: 'Log in to Tidy' });
    await user.type(screen.getByLabelText('Email'), EMAIL);
    await user.type(screen.getByLabelText('Password', { exact: true }), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(
      await screen.findByText(
        'Check your email and follow the link we sent before logging in.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Didn’t get the email? Check your spam folder, or we can send a fresh link.',
      ),
    ).toBeInTheDocument();
    expect(fake.session).toBeNull();
    expectNoProviderCopy();

    await user.click(screen.getByRole('button', { name: 'Resend email' }));
    const notice = await screen.findByText(
      'Email sent to ada@example.com. Check your inbox for the new link.',
    );
    expect(notice.closest('.auth-notice')).toHaveAttribute('role', 'status');
    expect(fake.lastAuthCall('resend')?.[0]).toEqual({
      type: 'signup',
      email: EMAIL,
      options: { emailRedirectTo: `${window.location.origin}/auth/confirm` },
    });

    await user.type(screen.getByLabelText('Password', { exact: true }), 'x');
    expect(
      screen.queryByText(
        'Check your email and follow the link we sent before logging in.',
      ),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resend email' })).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        'Email sent to ada@example.com. Check your inbox for the new link.',
      ),
    ).not.toBeInTheDocument();
  });
});

describe('email-link landing and password reset', () => {
  beforeEach(() => {
    fake.reset();
    document.title = 'Tidy';
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('verifies a token_hash link, signs the user in, and opens the app', async () => {
    const pending = fake.seedUnconfirmedUser(EMAIL, PASSWORD);
    const user = userEvent.setup();
    renderAt('/auth/confirm?token_hash=signup-token-123&type=signup');

    expect(
      await screen.findByRole('heading', { name: 'You’re all set' }),
    ).toBeInTheDocument();
    expect(fake.lastAuthCall('verifyOtp')?.[0]).toEqual({
      token_hash: 'signup-token-123',
      type: 'signup',
    });
    expect(fake.users.get(pending.id)?.confirmed).toBe(true);
    expect(fake.session?.user).toEqual({ id: pending.id, email: EMAIL });
    expectNoProviderCopy();

    await user.click(screen.getByRole('link', { name: 'Go to Tidy' }));
    expect(
      await screen.findByRole('heading', { name: 'Your lists' }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
    expect(fake.dataCalls.some((call) => call.table === 'lists')).toBe(true);
  });

  it('falls back to the generic email OTP type for unrecognised type values', async () => {
    fake.seedUnconfirmedUser(EMAIL, PASSWORD);
    renderAt('/auth/confirm?token_hash=magic-token&type=something-new');

    await screen.findByRole('heading', { name: 'You’re all set' });
    expect(fake.lastAuthCall('verifyOtp')?.[0]).toEqual({
      token_hash: 'magic-token',
      type: 'email',
    });
  });

  it('explains error redirects and expired tokens without signing anyone in', async () => {
    const fromError = renderAt(
      '/auth/confirm?error=access_denied&error_description=Email+link+is+invalid',
    );
    expect(
      await screen.findByRole('heading', { name: 'This link didn’t work' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'This link has expired or has already been used. Go back to login to get a fresh one.',
      ),
    ).toBeInTheDocument();
    expect(fake.authCalls).toHaveLength(0);
    expect(fake.session).toBeNull();
    expectNoProviderCopy();
    fromError.unmount();

    fake.seedUnconfirmedUser(EMAIL, PASSWORD);
    renderAt('/auth/confirm?token_hash=expired-token&type=signup');
    expect(
      await screen.findByRole('heading', { name: 'This link didn’t work' }),
    ).toBeInTheDocument();
    expect(fake.lastAuthCall('verifyOtp')?.[0]).toEqual({
      token_hash: 'expired-token',
      type: 'signup',
    });
    expect(fake.session).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to login' })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  it('exchanges a ?code= link for a session and reports expired codes', async () => {
    const pending = fake.seedUnconfirmedUser(EMAIL, PASSWORD);
    const first = renderAt('/auth/confirm?code=valid-code');
    expect(
      await screen.findByRole('heading', { name: 'You’re all set' }),
    ).toBeInTheDocument();
    expect(fake.lastAuthCall('exchangeCodeForSession')?.[0]).toBe('valid-code');
    expect(fake.session?.user.id).toBe(pending.id);
    expect(fake.users.get(pending.id)?.confirmed).toBe(true);
    first.unmount();

    fake.reset();
    fake.seedUnconfirmedUser(EMAIL, PASSWORD);
    renderAt('/auth/confirm?code=expired-code');
    expect(
      await screen.findByRole('heading', { name: 'This link didn’t work' }),
    ).toBeInTheDocument();
    expect(fake.lastAuthCall('exchangeCodeForSession')?.[0]).toBe('expired-code');
    expect(fake.session).toBeNull();
  });

  it('accepts an implicit hash link once the session exists, and rejects bare visits', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    fake.setSessionFor(EMAIL);
    const implicit = renderAt('/auth/confirm#access_token=abc&refresh_token=def&type=signup');
    expect(
      await screen.findByRole('heading', { name: 'You’re all set' }),
    ).toBeInTheDocument();
    expect(fake.lastAuthCall('verifyOtp')).toBeNull();
    expect(fake.lastAuthCall('exchangeCodeForSession')).toBeNull();
    implicit.unmount();

    fake.reset();
    renderAt('/auth/confirm');
    expect(
      await screen.findByRole('heading', { name: 'This link didn’t work' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'This link is missing its verification details. Go back to login and request a new email.',
      ),
    ).toBeInTheDocument();
    expect(fake.authCalls).toHaveLength(0);
  });

  it('requests a reset link without revealing whether an account exists, and can resend', async () => {
    const user = userEvent.setup();
    renderAt('/forgot-password');

    expect(
      await screen.findByRole('heading', { name: 'Reset your password' }),
    ).toBeInTheDocument();

    const emailInput = screen.getByLabelText('Email');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('Enter your email address.')).toBeInTheDocument();
    expect(emailInput).toHaveFocus();
    expect(fake.authCalls).toHaveLength(0);

    await user.type(emailInput, 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(fake.authCalls).toHaveLength(0);

    await user.clear(emailInput);
    await user.type(emailInput, '  Nobody@Example.com ');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(
      await screen.findByRole('heading', { name: 'Check your email' }),
    ).toBeInTheDocument();
    expect(screen.getByText('nobody@example.com').tagName).toBe('STRONG');
    expect(screen.getByText(/If a Tidy account exists for/)).toHaveTextContent(
      'If a Tidy account exists for nobody@example.com, we sent a link to choose a new password. Open it to finish.',
    );
    expectNoProviderCopy();

    const redirect = `${window.location.origin}/reset-password`;
    expect(fake.lastAuthCall('resetPasswordForEmail')).toEqual([
      'nobody@example.com',
      { redirectTo: redirect },
    ]);
    expect(fake.session).toBeNull();
    expect(fake.dataCalls).toHaveLength(0);

    // Resend works even when no account exists (the API still answers calmly).
    const callsBefore = fake.authCalls.length;
    await user.click(screen.getByRole('button', { name: 'Resend email' }));
    const sent = await screen.findByText(
      'Email sent to nobody@example.com. Check your inbox for the new link.',
    );
    expect(sent.closest('.auth-notice')).toHaveAttribute('role', 'status');
    expect(fake.authCalls.length).toBe(callsBefore + 1);
    expect(fake.lastAuthCall('resetPasswordForEmail')).toEqual([
      'nobody@example.com',
      { redirectTo: redirect },
    ]);

    await user.click(screen.getByRole('link', { name: 'Back to login' }));
    expect(
      await screen.findByRole('heading', { name: 'Log in to Tidy' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('nobody@example.com');
  });

  it('explains a failed reset request, retries cleanly, and supports a different email', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    const user = userEvent.setup();
    renderAt('/forgot-password');

    await screen.findByRole('heading', { name: 'Reset your password' });
    const emailInput = screen.getByLabelText('Email');
    await user.type(emailInput, EMAIL);

    fake.queueAuthError('resetPasswordForEmail', {
      name: 'AuthApiError',
      message: 'unexpected failure',
      status: 500,
    });
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));

    const alert = await screen.findByText(
      'We couldn’t send that email right now. Please try again in a moment.',
    );
    expect(alert.closest('.form-alert')).toHaveAttribute('role', 'alert');
    await waitFor(() =>
      expect(alert.closest('.form-alert')).toHaveFocus(),
    );
    expect(
      screen.getByRole('heading', { name: 'Reset your password' }),
    ).toBeInTheDocument();

    // Retrying uses the same email and moves on.
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(
      await screen.findByRole('heading', { name: 'Check your email' }),
    ).toBeInTheDocument();

    // A failed resend stays on the panel with an alert.
    fake.queueAuthError('resetPasswordForEmail', {
      name: 'AuthApiError',
      message: 'temporarily unavailable',
      status: 503,
    });
    await user.click(screen.getByRole('button', { name: 'Resend email' }));
    expect(
      await screen.findByText(
        'We couldn’t send that email right now. Please try again in a moment.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Use a different email' }));
    expect(
      await screen.findByRole('heading', { name: 'Reset your password' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue(EMAIL);
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveFocus());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('carries a typed email from login to the forgot-password screen and back', async () => {
    const user = userEvent.setup();
    renderAt('/login');

    await screen.findByRole('heading', { name: 'Log in to Tidy' });
    await user.type(screen.getByLabelText('Email'), '  Ada@Example.com ');
    await user.click(screen.getByRole('link', { name: 'Forgot password?' }));

    expect(
      await screen.findByRole('heading', { name: 'Reset your password' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('ada@example.com');

    // Editing the address on the forgot screen carries the correction back.
    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'Grace@Example.com');
    await user.click(screen.getByRole('link', { name: 'Back to login' }));
    expect(
      await screen.findByRole('heading', { name: 'Log in to Tidy' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('grace@example.com');
  });

  it('rejects the reset form without a recovery session or with an error link', async () => {
    const noSession = renderAt('/reset-password');
    expect(
      await screen.findByRole('heading', { name: 'That reset link didn’t work' }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
    expect(fake.dataCalls).toHaveLength(0);
    expectNoProviderCopy();

    await userEvent.setup().click(screen.getByRole('link', { name: 'Request a new link' }));
    expect(
      await screen.findByRole('heading', { name: 'Reset your password' }),
    ).toBeInTheDocument();
    noSession.unmount();

    fake.reset();
    fake.seedUser(EMAIL, PASSWORD);
    fake.setSessionFor(EMAIL);
    renderAt('/reset-password?error=access_denied&error_description=Email+link+is+invalid');
    expect(
      await screen.findByRole('heading', { name: 'That reset link didn’t work' }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  });

  it('validates a new password, reports update errors, and changes the password', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    fake.setSessionFor(EMAIL);
    const user = userEvent.setup();
    const view = renderAt('/reset-password');

    expect(
      await screen.findByRole('heading', { name: 'Choose a new password' }),
    ).toBeInTheDocument();
    expect(screen.getByText(EMAIL)).toBeInTheDocument();
    expectNoProviderCopy();

    const newPassword = screen.getByLabelText('New password');
    const confirmPassword = screen.getByLabelText('Confirm new password');

    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(screen.getByText('Choose a password.')).toBeInTheDocument();
    expect(screen.getByText('Re-enter your password.')).toBeInTheDocument();
    expect(newPassword).toHaveFocus();
    expect(fake.lastAuthCall('updateUser')).toBeNull();

    await user.type(newPassword, 'short');
    await user.type(confirmPassword, 'short');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText('Use at least 8 characters.')).toBeInTheDocument();
    expect(screen.queryByText('Re-enter your password.')).not.toBeInTheDocument();
    expect(newPassword).toHaveFocus();

    await user.clear(newPassword);
    await user.type(newPassword, 'new-password-123');
    await user.clear(confirmPassword);
    await user.type(confirmPassword, 'different-password');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText('Passwords don’t match.')).toBeInTheDocument();
    expect(confirmPassword).toHaveFocus();
    expect(fake.lastAuthCall('updateUser')).toBeNull();

    await user.clear(confirmPassword);
    await user.type(confirmPassword, 'new-password-123');
    fake.queueAuthError('updateUser', {
      name: 'AuthApiError',
      message: 'New password should be different from the old password.',
      code: 'same_password',
      status: 422,
    });
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(
      await screen.findByText(
        'Choose a new password that’s different from your old one.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Choose a new password' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(
      await screen.findByRole('heading', { name: 'Your password is changed' }),
    ).toBeInTheDocument();
    expect(fake.lastAuthCall('updateUser')?.[0]).toEqual({
      password: 'new-password-123',
    });
    expect(fake.users.get('user-1')?.password).toBe('new-password-123');
    expect(fake.session?.user.email).toBe(EMAIL);
    expect(fake.dataCalls).toHaveLength(0);
    view.unmount();

    // The new password works on a fresh login; the old one no longer does.
    cleanup();
    fake.session = null;
    renderAt('/login');
    await screen.findByRole('heading', { name: 'Log in to Tidy' });

    await user.type(screen.getByLabelText('Email'), EMAIL);
    await user.type(screen.getByLabelText('Password', { exact: true }), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(
      await screen.findByText('Incorrect email or password. Please try again.'),
    ).toBeInTheDocument();
    expect(fake.session).toBeNull();

    await user.clear(screen.getByLabelText('Password', { exact: true }));
    await user.type(
      screen.getByLabelText('Password', { exact: true }),
      'new-password-123',
    );
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(
      await screen.findByRole('heading', { name: 'Your lists' }),
    ).toBeInTheDocument();
    expect(
      (fake.session as unknown as { user: { email: string } } | null)?.user.email,
    ).toBe(EMAIL);
    expect(window.location.pathname).toBe('/');
  });

  it('keeps provider and settings language out of every auth screen', async () => {
    const pages: Array<[string, string]> = [
      ['/login', 'Log in to Tidy'],
      ['/signup', 'Create your Tidy account'],
      ['/forgot-password', 'Reset your password'],
      ['/auth/confirm', 'This link didn’t work'],
      ['/reset-password', 'That reset link didn’t work'],
    ];

    for (const [path, heading] of pages) {
      renderAt(path);
      expect(
        await screen.findByRole('heading', { name: heading }),
      ).toBeInTheDocument();
      expectNoProviderCopy();
      cleanup();
    }

    fake.requireEmailConfirmation = true;
    const user = userEvent.setup();
    renderAt('/signup');
    await screen.findByRole('heading', { name: 'Create your Tidy account' });
    await fillSignup(user, EMAIL);
    await screen.findByRole('heading', { name: 'Check your email' });
    expectNoProviderCopy();
    cleanup();

    fake.reset();
    fake.seedUnconfirmedUser(EMAIL, PASSWORD);
    const secondUser = userEvent.setup();
    renderAt('/login');
    await screen.findByRole('heading', { name: 'Log in to Tidy' });
    await secondUser.type(screen.getByLabelText('Email'), EMAIL);
    await secondUser.type(screen.getByLabelText('Password', { exact: true }), PASSWORD);
    await secondUser.click(screen.getByRole('button', { name: 'Log in' }));
    await screen.findByText(
      'Check your email and follow the link we sent before logging in.',
    );
    expectNoProviderCopy();
    cleanup();

    fake.reset();
    renderAt('/forgot-password');
    await screen.findByRole('heading', { name: 'Reset your password' });
    await user.type(screen.getByLabelText('Email'), EMAIL);
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    await screen.findByRole('heading', { name: 'Check your email' });
    expectNoProviderCopy();
  });
});
