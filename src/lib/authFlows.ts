import { supabase } from './supabase';
import { getAuthErrorInfo } from './authErrors';
import { normalizeEmail } from './validation';

export const AUTH_CONFIRM_PATH = '/auth/confirm';
export const RESET_PASSWORD_PATH = '/reset-password';

/** Absolute URL on the current origin, used for Supabase email redirects. */
export function authRedirectUrl(path: string): string {
  return `${window.location.origin}${path}`;
}

export type ResendOutcome = { ok: boolean; message: string };

/**
 * Send (or resend) a sign-up confirmation email. User-facing copy only talks
 * about checking an inbox — never about project or provider settings.
 */
export async function resendConfirmationEmail(rawEmail: string): Promise<ResendOutcome> {
  const email = normalizeEmail(rawEmail);
  try {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: authRedirectUrl(AUTH_CONFIRM_PATH) },
    });
    if (error) {
      return { ok: false, message: getAuthErrorInfo(error, 'resend').message };
    }
    return {
      ok: true,
      message: `Email sent to ${email}. Check your inbox for the new link.`,
    };
  } catch {
    return {
      ok: false,
      message: 'We couldn’t reach the server. Check your connection and try again.',
    };
  }
}
