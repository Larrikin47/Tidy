import type { Item, List, ListFilter, RawList } from '../types';

function byCreatedAt<T extends { created_at: string; id: string }>(a: T, b: T): number {
  const timeA = Date.parse(a.created_at);
  const timeB = Date.parse(b.created_at);
  if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
    return timeA - timeB;
  }
  return a.id.localeCompare(b.id);
}

/** Manual position first, with creation time and id as deterministic ties. */
export function sortItems(items: readonly Item[]): Item[] {
  return [...items].sort((a, b) => {
    if (a.position !== b.position) return a.position - b.position;
    return byCreatedAt(a, b);
  });
}

export function normalizeLists(rows: readonly RawList[]): List[] {
  return rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      created_at: row.created_at,
      user_id: row.user_id,
      shares: (row.list_shares ?? [])
        .map((share) => ({
          user_id: share.user_id,
          email: share.email,
          created_at: share.created_at,
        }))
        .sort((a, b) => a.email.localeCompare(b.email)),
      items: sortItems(
        (row.items ?? []).map((item, index) => ({
          id: item.id,
          list_id: item.list_id ?? row.id,
          text: item.text,
          done: Boolean(item.done),
          due_date: item.due_date ?? null,
          position: item.position ?? (index + 1) * 1000,
          created_at: item.created_at,
        })),
      ),
    }))
    .sort(byCreatedAt);
}

/** Open items stay on top in manual order; done items sit below them. */
export function splitItems(items: readonly Item[]): { open: Item[]; done: Item[] } {
  const sorted = sortItems(items);
  return {
    open: sorted.filter((item) => !item.done),
    done: sorted.filter((item) => item.done),
  };
}

export function filterItems(items: readonly Item[], filter: ListFilter): Item[] {
  const sorted = sortItems(items);
  if (filter === 'all') return sorted;
  return sorted.filter((item) => (filter === 'done' ? item.done : !item.done));
}

export function countOpen(items: readonly Item[]): number {
  let count = 0;
  for (const item of items) {
    if (!item.done) count += 1;
  }
  return count;
}

export function formatOpenCount(count: number): string {
  return `${count} open`;
}

/**
 * Move an id up/down inside an ordered list of open-item ids. Out-of-range
 * moves and unknown ids leave the order unchanged. Never mutates the input.
 */
export function moveItemBy(
  ids: readonly string[],
  itemId: string,
  offset: number,
): string[] {
  const next = [...ids];
  const from = next.indexOf(itemId);
  if (from === -1) return next;
  const to = from + offset;
  if (to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Move `itemId` to the slot currently occupied by `targetId`. */
export function moveItemTo(
  ids: readonly string[],
  itemId: string,
  targetId: string,
): string[] {
  const next = [...ids];
  const from = next.indexOf(itemId);
  const to = next.indexOf(targetId);
  if (from === -1 || to === -1 || from === to) return next;
  next.splice(from, 1);
  next.splice(to, 0, itemId);
  return next;
}

/**
 * Build the complete id order sent to reorder_items: the requested open-item
 * order first, followed by every done item in its current order. Any missing
 * open ids are appended so the result is always a full permutation.
 */
export function buildReorderIds(
  items: readonly Item[],
  orderedOpenIds: readonly string[],
): string[] {
  const { open, done } = splitItems(items);
  const openIdSet = new Set(open.map((item) => item.id));
  const orderedOpen: string[] = [];
  const seen = new Set<string>();
  for (const id of orderedOpenIds) {
    if (openIdSet.has(id) && !seen.has(id)) {
      seen.add(id);
      orderedOpen.push(id);
    }
  }
  for (const item of open) {
    if (!seen.has(item.id)) orderedOpen.push(item.id);
  }
  return [...orderedOpen, ...done.map((item) => item.id)];
}
