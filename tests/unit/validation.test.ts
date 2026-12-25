import { describe, expect, it } from 'vitest';
import {
  ITEM_TEXT_MAX,
  LIST_NAME_MAX,
  confirmPasswordError,
  dueDateError,
  emailError,
  itemTextError,
  listNameError,
  normalizeEmail,
  passwordError,
} from '../../src/lib/validation';

describe('normalizeEmail', () => {
  it('trims surrounding whitespace and lowercases the address', () => {
    expect(normalizeEmail('  Ada@Example.COM  ')).toBe('ada@example.com');
  });
});

describe('emailError', () => {
  it('requires an address', () => {
    expect(emailError('')).toBe('Enter your email address.');
    expect(emailError('   ')).toBe('Enter your email address.');
  });

  it.each(['ada', 'ada@', '@example.com', 'ada@example', 'ada @example.com', 'ada@example .com'])(
    'rejects malformed address %j',
    (value) => {
      expect(emailError(value)).toBe('Enter a valid email address.');
    },
  );

  it('accepts common valid addresses, including plus tags', () => {
    expect(emailError('ada@example.com')).toBeNull();
    expect(emailError('  ada+lists@example.co.uk ')).toBeNull();
  });

  it('rejects an address longer than 254 characters', () => {
    expect(emailError(`${'a'.repeat(250)}@example.com`)).toBe(
      'That email address is too long.',
    );
  });
});

describe('passwordError', () => {
  it('uses mode-specific empty messages', () => {
    expect(passwordError('', 'login')).toBe('Enter your password.');
    expect(passwordError('', 'signup')).toBe('Choose a password.');
  });

  it('requires at least 8 characters when signing up', () => {
    expect(passwordError('1234567', 'signup')).toBe('Use at least 8 characters.');
    expect(passwordError('12345678', 'signup')).toBeNull();
  });

  it('does not apply the signup minimum on login', () => {
    expect(passwordError('short', 'login')).toBeNull();
  });

  it('rejects passwords longer than bcrypt’s 72-byte limit', () => {
    expect(passwordError('a'.repeat(73), 'signup')).toBe(
      'That password is too long. Use 72 characters or fewer.',
    );
    expect(passwordError('a'.repeat(72), 'login')).toBeNull();
    // Multi-byte characters count by UTF-8 bytes, not code units.
    expect(passwordError('é'.repeat(37), 'signup')).toContain('too long');
  });
});

describe('confirmPasswordError', () => {
  it('requires the confirmation field', () => {
    expect(confirmPasswordError('password123', '')).toBe('Re-enter your password.');
  });

  it('requires matching passwords', () => {
    expect(confirmPasswordError('password123', 'password124')).toBe(
      'Passwords don’t match.',
    );
    expect(confirmPasswordError('password123', 'password123')).toBeNull();
  });
});

describe('listNameError', () => {
  it('rejects blank or whitespace-only names', () => {
    expect(listNameError('')).toBe('Enter a name for your list.');
    expect(listNameError('    ')).toBe('Enter a name for your list.');
  });

  it('allows names up to 60 trimmed characters', () => {
    expect(listNameError(`  ${'a'.repeat(LIST_NAME_MAX)}  `)).toBeNull();
    expect(listNameError('a'.repeat(LIST_NAME_MAX + 1))).toBe(
      'Keep list names to 60 characters or fewer.',
    );
  });
});

describe('itemTextError', () => {
  it('rejects blank text', () => {
    expect(itemTextError('')).toBe('Enter an item first.');
    expect(itemTextError('   ')).toBe('Enter an item first.');
  });

  it('allows text up to 200 trimmed characters', () => {
    expect(itemTextError(`  ${'a'.repeat(ITEM_TEXT_MAX)}  `)).toBeNull();
    expect(itemTextError('a'.repeat(ITEM_TEXT_MAX + 1))).toBe(
      'Keep items to 200 characters or fewer.',
    );
  });
});

describe('dueDateError', () => {
  it('treats an empty or omitted due date as optional', () => {
    expect(dueDateError('')).toBeNull();
    expect(dueDateError('   ')).toBeNull();
    expect(dueDateError(null)).toBeNull();
    expect(dueDateError(undefined)).toBeNull();
  });

  it('accepts real calendar dates in YYYY-MM-DD form', () => {
    expect(dueDateError('2026-12-31')).toBeNull();
    expect(dueDateError(' 2024-02-29 ')).toBeNull();
  });

  it.each(['2026-02-30', '2026-13-01', '12/31/2026', 'tomorrow', '2026-12-31T00:00:00Z'])(
    'rejects invalid due date %j',
    (value) => {
      expect(dueDateError(value)).toBe('Enter a valid due date.');
    },
  );
});
