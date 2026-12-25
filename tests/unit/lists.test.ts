import { describe, expect, it } from 'vitest';
import {
  buildReorderIds,
  countOpen,
  filterItems,
  formatOpenCount,
  moveItemBy,
  moveItemTo,
  normalizeLists,
  sortItems,
  splitItems,
} from '../../src/lib/lists';
import type { Item, RawList } from '../../src/types';

function item(id: string, overrides: Partial<Item> = {}): Item {
  return {
    id,
    list_id: 'list-1',
    text: `Item ${id}`,
    done: false,
    due_date: null,
    position: 0,
    created_at: `2026-01-01T00:00:0${id.slice(-1)}.000Z`,
    ...overrides,
  };
}

describe('normalizeLists', () => {
  it('sorts lists and their items by creation time and fills missing list ids', () => {
    const rows: RawList[] = [
      {
        id: 'list-b',
        user_id: 'user-1',
        name: 'Second',
        created_at: '2026-01-02T00:00:00.000Z',
        items: [
          { id: 'item-2', text: 'Later', done: true, created_at: '2026-01-02T00:00:02.000Z' },
          {
            id: 'item-1',
            list_id: 'list-b',
            text: 'Earlier',
            done: false,
            created_at: '2026-01-02T00:00:01.000Z',
          },
        ],
      },
      {
        id: 'list-a',
        user_id: 'user-1',
        name: 'First',
        created_at: '2026-01-01T00:00:00.000Z',
        items: null,
      },
    ];

    const result = normalizeLists(rows);

    expect(result.map((list) => list.name)).toEqual(['First', 'Second']);
    expect(result.map((list) => list.user_id)).toEqual(['user-1', 'user-1']);
    // Items without a stored position are numbered in the order they arrive.
    expect(result[0].items).toEqual([]);
    expect(result[1].items.map((entry) => entry.text)).toEqual(['Later', 'Earlier']);
    expect(result[1].items.every((entry) => entry.list_id === 'list-b')).toBe(true);
    expect(result[1].items[0].done).toBe(true);
    expect(result[1].items.map((entry) => entry.position)).toEqual([1000, 2000]);
    expect(result[1].items.every((entry) => entry.due_date === null)).toBe(true);
  });

  it('handles lists without items, shares, or due dates and sorts shares by email', () => {
    const result = normalizeLists([
      {
        id: 'list-a',
        user_id: 'user-1',
        name: 'Solo',
        created_at: '2026-01-01T00:00:00.000Z',
        list_shares: [
          {
            user_id: 'user-3',
            email: 'zoe@example.com',
            created_at: '2026-01-03T00:00:00.000Z',
          },
          {
            user_id: 'user-2',
            email: 'ada@example.com',
            created_at: '2026-01-02T00:00:00.000Z',
          },
        ],
      },
    ]);
    expect(result[0].items).toEqual([]);
    expect(result[0].shares.map((share) => share.email)).toEqual([
      'ada@example.com',
      'zoe@example.com',
    ]);
  });

  it('keeps stored due dates and manual positions, sorting by position first', () => {
    const result = normalizeLists([
      {
        id: 'list-a',
        user_id: 'user-1',
        name: 'Ordered',
        created_at: '2026-01-01T00:00:00.000Z',
        items: [
          {
            id: 'item-1',
            text: 'Second',
            done: false,
            due_date: '2026-02-01',
            position: 2000,
            created_at: '2026-01-01T00:00:01.000Z',
          },
          {
            id: 'item-2',
            text: 'First',
            done: false,
            due_date: null,
            position: 1000,
            created_at: '2026-01-01T00:00:02.000Z',
          },
        ],
      },
    ]);
    expect(result[0].items.map((entry) => entry.text)).toEqual(['First', 'Second']);
    expect(result[0].items[1].due_date).toBe('2026-02-01');
  });
});

describe('splitItems and counts', () => {
  const items: Item[] = [
    item('item-1', { done: true }),
    item('item-2', { done: false }),
    item('item-3', { done: true }),
    item('item-4', { done: false }),
  ];

  it('puts open items first in creation order and done items below', () => {
    const { open, done } = splitItems(items);
    expect(open.map((entry) => entry.id)).toEqual(['item-2', 'item-4']);
    expect(done.map((entry) => entry.id)).toEqual(['item-1', 'item-3']);
  });

  it('uses manual position before creation time', () => {
    const { open, done } = splitItems([
      item('item-1', { position: 3000 }),
      item('item-2', { position: 1000 }),
      item('item-3', { position: 2000, done: true }),
    ]);
    expect(open.map((entry) => entry.id)).toEqual(['item-2', 'item-1']);
    expect(done.map((entry) => entry.id)).toEqual(['item-3']);
  });

  it('does not mutate the input array', () => {
    const input = [item('item-2', { position: 2000 }), item('item-1', { position: 1000 })];
    const sorted = sortItems(input);
    expect(input.map((entry) => entry.id)).toEqual(['item-2', 'item-1']);
    expect(sorted.map((entry) => entry.id)).toEqual(['item-1', 'item-2']);
  });

  it('counts only open items', () => {
    expect(countOpen(items)).toBe(2);
    expect(countOpen([])).toBe(0);
    expect(countOpen([item('item-1', { done: true })])).toBe(0);
  });

  it('formats the open count label', () => {
    expect(formatOpenCount(0)).toBe('0 open');
    expect(formatOpenCount(3)).toBe('3 open');
  });

  it('orders identical timestamps deterministically by id', () => {
    const sameTime = '2026-01-01T00:00:00.000Z';
    const sorted = sortItems([
      item('item-b', { created_at: sameTime }),
      item('item-a', { created_at: sameTime }),
    ]);
    expect(sorted.map((entry) => entry.id)).toEqual(['item-a', 'item-b']);
  });
});

describe('filterItems', () => {
  const items = [
    item('item-1', { position: 2000, done: false }),
    item('item-2', { position: 1000, done: true }),
    item('item-3', { position: 3000, done: false }),
  ];

  it('returns every item in manual order for "all"', () => {
    expect(filterItems(items, 'all').map((entry) => entry.id)).toEqual([
      'item-2',
      'item-1',
      'item-3',
    ]);
  });

  it('returns only open or only done items, still in manual order', () => {
    expect(filterItems(items, 'open').map((entry) => entry.id)).toEqual([
      'item-1',
      'item-3',
    ]);
    expect(filterItems(items, 'done').map((entry) => entry.id)).toEqual(['item-2']);
  });
});

describe('manual reordering helpers', () => {
  const ids = ['a', 'b', 'c', 'd'];

  it('moves an id up or down by one slot without mutating the input', () => {
    const original = [...ids];
    expect(moveItemBy(ids, 'c', -1)).toEqual(['a', 'c', 'b', 'd']);
    expect(moveItemBy(ids, 'b', 1)).toEqual(['a', 'c', 'b', 'd']);
    expect(ids).toEqual(original);
  });

  it('leaves the order unchanged for edge or unknown ids', () => {
    expect(moveItemBy(ids, 'a', -1)).toEqual(ids);
    expect(moveItemBy(ids, 'd', 1)).toEqual(ids);
    expect(moveItemBy(ids, 'missing', 1)).toEqual(ids);
    expect(moveItemTo(ids, 'a', 'a')).toEqual(ids);
    expect(moveItemTo(ids, 'missing', 'a')).toEqual(ids);
  });

  it('moves an id into the slot currently occupied by a drop target', () => {
    expect(moveItemTo(ids, 'd', 'b')).toEqual(['a', 'd', 'b', 'c']);
    expect(moveItemTo(ids, 'a', 'c')).toEqual(['b', 'c', 'a', 'd']);
    expect(ids).toEqual(['a', 'b', 'c', 'd']);
  });

  it('builds a complete permutation: requested open order first, then done items', () => {
    const items = [
      item('open-1', { position: 1000 }),
      item('done-1', { position: 2000, done: true }),
      item('open-2', { position: 3000 }),
      item('open-3', { position: 4000 }),
      item('done-2', { position: 5000, done: true }),
    ];

    expect(buildReorderIds(items, ['open-3', 'open-1', 'open-2'])).toEqual([
      'open-3',
      'open-1',
      'open-2',
      'done-1',
      'done-2',
    ]);
  });

  it('never loses or duplicates ids when the requested order is partial or has junk', () => {
    const items = [
      item('open-1', { position: 1000 }),
      item('open-2', { position: 2000 }),
      item('done-1', { position: 3000, done: true }),
    ];
    expect(buildReorderIds(items, ['open-2', 'open-2', 'done-1', 'junk'])).toEqual([
      'open-2',
      'open-1',
      'done-1',
    ]);
    expect(buildReorderIds(items, [])).toEqual(['open-1', 'open-2', 'done-1']);
  });
});
