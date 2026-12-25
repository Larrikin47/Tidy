import { isValidIsoDate } from './dates';

export const LIST_NAME_MAX = 60;
export const ITEM_TEXT_MAX = 200;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX_BYTES = 72;
export const EMAIL_MAX = 254;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function emailError(value: string): string | null {
  const email = normalizeEmail(value);
  if (!email) return 'Enter your email address.';
  if (email.length > EMAIL_MAX) return 'That email address is too long.';
  if (!EMAIL_PATTERN.test(email)) return 'Enter a valid email address.';
  return null;
}

export function passwordError(
  value: string,
  mode: 'login' | 'signup',
): string | null {
  if (!value) {
    return mode === 'login' ? 'Enter your password.' : 'Choose a password.';
  }
  if (mode === 'signup' && value.length < PASSWORD_MIN) {
    return `Use at least ${PASSWORD_MIN} characters.`;
  }
  const bytes = new TextEncoder().encode(value).length;
  if (bytes > PASSWORD_MAX_BYTES) {
    return 'That password is too long. Use 72 characters or fewer.';
  }
  return null;
}

export function confirmPasswordError(
  password: string,
  confirmation: string,
): string | null {
  if (!confirmation) return 'Re-enter your password.';
  if (password !== confirmation) return 'Passwords don’t match.';
  return null;
}

export function listNameError(value: string): string | null {
  const name = value.trim();
  if (!name) return 'Enter a name for your list.';
  if (name.length > LIST_NAME_MAX) {
    return `Keep list names to ${LIST_NAME_MAX} characters or fewer.`;
  }
  return null;
}

export function itemTextError(value: string): string | null {
  const text = value.trim();
  if (!text) return 'Enter an item first.';
  if (text.length > ITEM_TEXT_MAX) {
    return `Keep items to ${ITEM_TEXT_MAX} characters or fewer.`;
  }
  return null;
}

/** Due dates are optional; when present they must be a real YYYY-MM-DD date. */
export function dueDateError(value: string | null | undefined): string | null {
  const date = (value ?? '').trim();
  if (!date) return null;
  if (!isValidIsoDate(date)) return 'Enter a valid due date.';
  return null;
}
