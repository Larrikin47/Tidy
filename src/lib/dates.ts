const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export type DueTone = 'overdue' | 'today' | 'soon' | 'normal' | 'done';

export type DueInfo = {
  /** Short, user-facing label such as “Due today” or “Overdue · Dec 21”. */
  label: string;
  tone: DueTone;
  /** True only for unfinished items whose date is before today. */
  overdue: boolean;
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local calendar date as YYYY-MM-DD (not UTC, so evenings don't shift days). */
export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayIso(now: Date = new Date()): string {
  return toIsoDate(now);
}

/** Parse a YYYY-MM-DD string as a local calendar date (noon avoids DST edges). */
export function parseIsoDate(value: string): Date | null {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function isValidIsoDate(value: string): boolean {
  return parseIsoDate(value) !== null;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to) - startOfDay(from)) / 86_400_000);
}

function formatShort(date: Date, today: Date): string {
  const sameYear = date.getFullYear() === today.getFullYear();
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/**
 * Describe an item's due date relative to `now`. Completed items are never
 * shown as overdue; they keep a quiet date label instead.
 */
export function describeDueDate(
  dueDate: string | null | undefined,
  options: { done?: boolean; now?: Date } = {},
): DueInfo | null {
  if (!dueDate) return null;
  const parsed = parseIsoDate(dueDate);
  if (!parsed) return null;
  const now = options.now ?? new Date();
  const short = formatShort(parsed, now);
  const diff = daysBetween(now, parsed);

  if (options.done) {
    return { label: short, tone: 'done', overdue: false };
  }
  if (diff < 0) {
    return { label: `Overdue · ${short}`, tone: 'overdue', overdue: true };
  }
  if (diff === 0) {
    return { label: 'Due today', tone: 'today', overdue: false };
  }
  if (diff === 1) {
    return { label: 'Due tomorrow', tone: 'soon', overdue: false };
  }
  return { label: `Due ${short}`, tone: 'normal', overdue: false };
}
