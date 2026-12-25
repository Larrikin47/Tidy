import { describe, expect, it } from 'vitest';
import {
  getAuthErrorInfo,
  mapAuthError,
  mapDataError,
  safeRedirect,
} from '../../src/lib/authErrors';

describe('auth error mapping', () => {
  it('maps wrong credentials on login to a clear, friendly message', () => {
    expect(
      mapAuthError(
        {
          name: 'AuthApiError',
          message: 'Invalid login credentials',
          code: 'invalid_credentials',
          status: 400,
        },
        'login',
      ),
    ).toBe('Incorrect email or password. Please try again.');
  });

  it('still maps legacy login error messages without a code', () => {
    expect(mapAuthError({ message: 'Invalid login credentials' }, 'login')).toBe(
      'Incorrect email or password. Please try again.',
    );
  });

  it('maps unconfirmed email on login', () => {
    expect(
      mapAuthError({ code: 'email_not_confirmed', message: 'Email not confirmed' }, 'login'),
    ).toBe('Check your email and follow the link we sent before logging in.');
  });

  it.each([
    [{ code: 'user_already_exists', message: 'User already registered' }],
    [{ code: 'email_exists', message: 'An account with this email already exists' }],
    [{ message: 'User already registered' }],
    [{ message: 'A user with this email address has already been registered' }],
  ])('flags duplicate signups clearly (%j)', (error) => {
    const info = getAuthErrorInfo(error, 'signup');
    expect(info.duplicate).toBe(true);
    expect(info.message).toBe(
      'An account with this email already exists. Try logging in instead.',
    );
  });

  it('recognizes network failures hidden in fetch errors', () => {
    expect(
      mapAuthError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }, 'login'),
    ).toBe('We couldn’t reach the server. Check your connection and try again.');
    expect(mapAuthError({ message: 'TypeError: Load failed' }, 'signup')).toBe(
      'We couldn’t reach the server. Check your connection and try again.',
    );
  });

  it('maps rate limits, weak passwords and invalid email shapes', () => {
    expect(mapAuthError({ status: 429, message: 'Rate limit exceeded' }, 'login')).toBe(
      'Too many attempts. Please wait a moment and try again.',
    );
    expect(mapAuthError({ code: 'weak_password', message: 'Password is too weak' }, 'signup')).toBe(
      'That password is too weak. Use at least 8 characters.',
    );
    expect(
      mapAuthError({ code: 'email_address_invalid', message: 'Invalid email' }, 'signup'),
    ).toBe('Enter a valid email address.');
  });

  it('falls back to safe context-specific copy rather than raw server text', () => {
    const info = getAuthErrorInfo(
      { code: 'unexpected_failure', message: 'relation "auth.users" does not exist' },
      'signup',
    );
    expect(info.message).toBe('We couldn’t create your account right now. Please try again.');
    expect(info.message).not.toContain('auth.users');
  });

  it('tolerates missing or null error objects', () => {
    expect(getAuthErrorInfo(null, 'login').message).toBe(
      'We couldn’t log you in right now. Please try again.',
    );
  });
});

describe('mapDataError', () => {
  it('detects network failures', () => {
    expect(mapDataError({ message: 'TypeError: Failed to fetch' }, 'Fallback')).toBe(
      'We couldn’t reach the server. Check your connection and try again.',
    );
    expect(mapDataError({ name: 'AuthRetryableFetchError', message: 'fetch failed' }, 'Fallback')).toBe(
      'We couldn’t reach the server. Check your connection and try again.',
    );
  });

  it('uses the supplied fallback for everything else', () => {
    expect(mapDataError({ message: 'duplicate key value' }, 'Could not save.')).toBe(
      'Could not save.',
    );
    expect(mapDataError(null, 'Could not save.')).toBe('Could not save.');
    expect(mapDataError(undefined, 'Could not save.')).toBe('Could not save.');
  });
});

describe('safeRedirect', () => {
  it('keeps same-origin app paths, including query strings', () => {
    expect(safeRedirect('/lists/abc')).toBe('/lists/abc');
    expect(safeRedirect('/lists/abc?tab=open')).toBe('/lists/abc?tab=open');
    expect(safeRedirect('/')).toBe('/');
  });

  it.each([
    undefined,
    null,
    42,
    '',
    'lists/abc',
    'https://evil.example/lists/abc',
    '//evil.example/lists/abc',
    '/\\evil.example',
    'javascript:alert(1)',
    '/login',
    '/login?email=a@b.com',
    '/signup',
    '/signup?from=/x',
  ])('falls back to home for %j', (value) => {
    expect(safeRedirect(value)).toBe('/');
  });
});
