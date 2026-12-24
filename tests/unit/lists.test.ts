import { describe, expect, it } from 'vitest';
import {
  countOpen,
  formatOpenCount,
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
    created_at: `2026-01-01T00:00:0${id.slice(-1)}.000Z`,
    ...overrides,
  };
}

describe('normalizeLists', () => {
  it('sorts lists and their items by creation time and fills missing list ids', () => {
    const rows: RawList[] = [
      {
        id: 'list-b',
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
        name: 'First',
        created_at: '2026-01-01T00:00:00.000Z',
        items: null,
      },
    ];

    const result = normalizeLists(rows);

    expect(result.map((list) => list.name)).toEqual(['First', 'Second']);
    expect(result[0].items).toEqual([]);
    expect(result[1].items.map((entry) => entry.text)).toEqual(['Earlier', 'Later']);
    expect(result[1].items.every((entry) => entry.list_id === 'list-b')).toBe(true);
    expect(result[1].items[1].done).toBe(true);
  });

  it('handles lists without an items property', () => {
    const result = normalizeLists([
      { id: 'list-a', name: 'Solo', created_at: '2026-01-01T00:00:00.000Z' },
    ]);
    expect(result[0].items).toEqual([]);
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

  it('does not mutate the input array', () => {
    const input = [item('item-2'), item('item-1')];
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
