import { describe, expect, it } from 'vitest';
import {
  describeDueDate,
  isValidIsoDate,
  parseIsoDate,
  toIsoDate,
  todayIso,
} from '../../src/lib/dates';

describe('ISO date helpers', () => {
  it('formats local calendar dates without converting to UTC', () => {
    expect(toIsoDate(new Date(2026, 0, 5, 23, 59, 59))).toBe('2026-01-05');
    expect(toIsoDate(new Date(2026, 11, 24, 0, 0, 1))).toBe('2026-12-24');
    expect(todayIso(new Date(2026, 1, 28, 18, 30))).toBe('2026-02-28');
  });

  it('parses real calendar dates as local noon', () => {
    const parsed = parseIsoDate('2026-12-24');
    expect(parsed).not.toBeNull();
    expect(parsed?.getFullYear()).toBe(2026);
    expect(parsed?.getMonth()).toBe(11);
    expect(parsed?.getDate()).toBe(24);
    expect(parsed?.getHours()).toBe(12);
    expect(parseIsoDate('2024-02-29')).not.toBeNull();
  });

  it.each([
    '',
    '2026-12-24T00:00:00Z',
    '2026-1-5',
    '24-12-2026',
    '2026-13-01',
    '2026-00-10',
    '2026-02-30',
    '2025-02-29',
    '2026-04-31',
    'not-a-date',
  ])('rejects invalid ISO date %j', (value) => {
    expect(parseIsoDate(value)).toBeNull();
    expect(isValidIsoDate(value)).toBe(false);
  });
});

describe('describeDueDate', () => {
  const now = new Date(2026, 11, 24, 15, 30);

  it('returns null when there is no valid due date', () => {
    expect(describeDueDate(null, { now })).toBeNull();
    expect(describeDueDate(undefined, { now })).toBeNull();
    expect(describeDueDate('', { now })).toBeNull();
    expect(describeDueDate('2026-02-30', { now })).toBeNull();
  });

  it('marks earlier unfinished due dates as overdue with a short date', () => {
    expect(describeDueDate('2026-12-23', { now })).toEqual({
      label: 'Overdue · Dec 23',
      tone: 'overdue',
      overdue: true,
    });
  });

  it('includes the year for due dates outside the current year', () => {
    expect(describeDueDate('2025-12-31', { now })).toEqual({
      label: 'Overdue · Dec 31, 2025',
      tone: 'overdue',
      overdue: true,
    });
    expect(describeDueDate('2027-01-05', { now })).toEqual({
      label: 'Due Jan 5, 2027',
      tone: 'normal',
      overdue: false,
    });
  });

  it('describes today, tomorrow and later in words', () => {
    expect(describeDueDate('2026-12-24', { now })).toEqual({
      label: 'Due today',
      tone: 'today',
      overdue: false,
    });
    expect(describeDueDate('2026-12-25', { now })).toEqual({
      label: 'Due tomorrow',
      tone: 'soon',
      overdue: false,
    });
    expect(describeDueDate('2026-12-26', { now })).toEqual({
      label: 'Due Dec 26',
      tone: 'normal',
      overdue: false,
    });
  });

  it('treats the next calendar day across a year boundary as tomorrow', () => {
    expect(
      describeDueDate('2027-01-01', { now: new Date(2026, 11, 31, 23, 45) }),
    ).toEqual({
      label: 'Due tomorrow',
      tone: 'soon',
      overdue: false,
    });
  });

  it('keeps completed items quiet and never overdue', () => {
    expect(describeDueDate('2025-12-31', { now, done: true })).toEqual({
      label: 'Dec 31, 2025',
      tone: 'done',
      overdue: false,
    });
    expect(describeDueDate('2026-12-24', { now, done: true })).toEqual({
      label: 'Dec 24',
      tone: 'done',
      overdue: false,
    });
    expect(describeDueDate('2026-12-26', { now, done: true })).toEqual({
      label: 'Dec 26',
      tone: 'done',
      overdue: false,
    });
  });

  it('defaults to the current clock when none is supplied', () => {
    const today = new Date();
    const info = describeDueDate(toIsoDate(today));
    expect(info?.label).toBe('Due today');
    expect(info?.tone).toBe('today');
  });
});
