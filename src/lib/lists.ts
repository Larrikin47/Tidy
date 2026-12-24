import type { Item, List, RawList } from '../types';

function byCreatedAt<T extends { created_at: string; id: string }>(a: T, b: T): number {
  const timeA = Date.parse(a.created_at);
  const timeB = Date.parse(b.created_at);
  if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
    return timeA - timeB;
  }
  return a.id.localeCompare(b.id);
}

export function sortItems(items: readonly Item[]): Item[] {
  return [...items].sort(byCreatedAt);
}

export function normalizeLists(rows: readonly RawList[]): List[] {
  return rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      created_at: row.created_at,
      items: sortItems(
        (row.items ?? []).map((item) => ({
          id: item.id,
          list_id: item.list_id ?? row.id,
          text: item.text,
          done: Boolean(item.done),
          created_at: item.created_at,
        })),
      ),
    }))
    .sort(byCreatedAt);
}

/** Open items stay in creation order; done items are split out below them. */
export function splitItems(items: readonly Item[]): { open: Item[]; done: Item[] } {
  const sorted = sortItems(items);
  return {
    open: sorted.filter((item) => !item.done),
    done: sorted.filter((item) => item.done),
  };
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
