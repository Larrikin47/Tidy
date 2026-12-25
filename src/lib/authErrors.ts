type AuthErrorLike = {
  code?: string | null;
  message?: string | null;
  status?: number | null;
  name?: string | null;
} | null | undefined;

export type AuthErrorContext =
  | 'login'
  | 'signup'
  | 'resend'
  | 'reset'
  | 'password';

export type AuthErrorInfo = {
  message: string;
  duplicate?: boolean;
  /** True when login failed only because the email address is unconfirmed. */
  unconfirmed?: boolean;
};

function isNetworkFailure(message: string, name: string): boolean {
  return (
    name === 'AuthRetryableFetchError' ||
    message.includes('failed to fetch') ||
    message.includes('networkerror') ||
    message.includes('network request failed') ||
    message.includes('load failed') ||
    message.includes('fetch failed')
  );
}

/**
 * Convert Supabase auth errors into short, safe, user-facing copy.
 * Never surfaces raw server messages: they are inconsistent and may leak detail.
 */
export function getAuthErrorInfo(
  error: AuthErrorLike,
  context: AuthErrorContext,
): AuthErrorInfo {
  const code = (error?.code ?? '').toLowerCase();
  const message = (error?.message ?? '').toLowerCase();
  const name = (error?.name ?? '').toLowerCase();
  const status = error?.status ?? 0;

  if (isNetworkFailure(message, name)) {
    return {
      message: 'We couldn’t reach the server. Check your connection and try again.',
    };
  }

  if (status === 429 || message.includes('rate limit') || message.includes('too many')) {
    return {
      message: 'Too many attempts. Please wait a moment and try again.',
    };
  }

  if (context === 'login') {
    if (code === 'invalid_credentials' || message.includes('invalid login credentials')) {
      return { message: 'Incorrect email or password. Please try again.' };
    }
    if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
      return {
        message:
          'Check your email and follow the link we sent before logging in.',
        unconfirmed: true,
      };
    }
    return { message: 'We couldn’t log you in right now. Please try again.' };
  }

  if (context === 'resend') {
    if (
      code === 'user_already_exists' ||
      code === 'email_exists' ||
      message.includes('already confirmed') ||
      message.includes('already been confirmed')
    ) {
      return {
        message: 'That email address is already verified. Try logging in instead.',
      };
    }
    if (code === 'user_not_found' || message.includes('user not found')) {
      return {
        message: 'We couldn’t find an unverified account for that email. Try logging in instead.',
      };
    }
    return {
      message: 'We couldn’t send that email right now. Please try again in a moment.',
    };
  }

  if (context === 'reset') {
    return {
      message: 'We couldn’t send that email right now. Please try again in a moment.',
    };
  }

  if (context === 'password') {
    if (
      code === 'same_password' ||
      message.includes('different from the old password') ||
      message.includes('should be different')
    ) {
      return { message: 'Choose a new password that’s different from your old one.' };
    }
    if (code === 'weak_password' || message.includes('password should be')) {
      return { message: 'That password is too weak. Use at least 8 characters.' };
    }
    return {
      message: 'We couldn’t update your password right now. Please try again.',
    };
  }

  const duplicate =
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    message.includes('already registered') ||
    message.includes('already been registered') ||
    message.includes('already exists');

  if (duplicate) {
    return {
      message: 'An account with this email already exists. Try logging in instead.',
      duplicate: true,
    };
  }
  if (code === 'weak_password' || message.includes('password should be')) {
    return { message: 'That password is too weak. Use at least 8 characters.' };
  }
  if (
    code === 'email_address_invalid' ||
    code === 'validation_failed' ||
    message.includes('invalid email') ||
    message.includes('unable to validate email')
  ) {
    return { message: 'Enter a valid email address.' };
  }
  if (code === 'signup_disabled' || code === 'email_provider_disabled') {
    return { message: 'New sign-ups are temporarily unavailable. Please try again later.' };
  }
  if (code === 'over_signup_rate_limit' || message.includes('signup')) {
    if (message.includes('rate') || message.includes('limit')) {
      return { message: 'Too many sign-up attempts. Please wait a moment and try again.' };
    }
  }
  return { message: 'We couldn’t create your account right now. Please try again.' };
}

export function mapAuthError(
  error: AuthErrorLike,
  context: AuthErrorContext,
): string {
  return getAuthErrorInfo(error, context).message;
}

/** Generic, safe copy for data-layer failures. */
export function mapDataError(error: unknown, action: string): string {
  const message = String((error as { message?: string } | null)?.message ?? '').toLowerCase();
  const name = String((error as { name?: string } | null)?.name ?? '').toLowerCase();
  if (
    name === 'authretryablefetcherror' ||
    message.includes('failed to fetch') ||
    message.includes('networkerror') ||
    message.includes('load failed') ||
    message.includes('fetch failed')
  ) {
    return 'We couldn’t reach the server. Check your connection and try again.';
  }
  return action;
}

const AUTH_ONLY_PATHS = [
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/auth/confirm',
];

/** Only allow same-origin, app-relative redirects after authentication. */
export function safeRedirect(from: unknown): string {
  if (typeof from !== 'string') return '/';
  if (!from.startsWith('/')) return '/';
  if (from.startsWith('//') || from.startsWith('/\\')) return '/';
  if (AUTH_ONLY_PATHS.some((path) => from === path || from.startsWith(`${path}?`))) {
    return '/';
  }
  return from;
}
