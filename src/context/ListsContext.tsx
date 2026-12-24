import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';
import type { Item, List, RawList } from '../types';
import { normalizeLists, sortItems } from '../lib/lists';
import { itemTextError, listNameError } from '../lib/validation';
import { mapDataError } from '../lib/authErrors';

type CreateListResult = { list: List | null; error: string | null };

type ListsContextValue = {
  lists: List[];
  loading: boolean;
  refreshing: boolean;
  loadError: string | null;
  retryLoad: () => Promise<void>;
  refresh: () => Promise<string | null>;
  createList: (name: string) => Promise<CreateListResult>;
  renameList: (listId: string, name: string) => Promise<string | null>;
  deleteList: (listId: string) => Promise<string | null>;
  addItem: (listId: string, text: string) => Promise<string | null>;
  setItemDone: (listId: string, itemId: string, done: boolean) => Promise<string | null>;
  editItem: (listId: string, itemId: string, text: string) => Promise<string | null>;
  deleteItem: (listId: string, itemId: string) => Promise<string | null>;
};

const ListsContext = createContext<ListsContextValue | null>(null);

type QueryResponse<T> = { data: T | null; error: unknown };
type QueryLike = PromiseLike<{ data: unknown; error: unknown }>;

/**
 * Supabase normally reports transport failures as `{ error }`, but a rejected
 * promise (for example a runtime fetch failure) must never leave a button stuck
 * in a pending state. This normalizes both shapes.
 */
async function runQuery<T>(operation: () => QueryLike): Promise<QueryResponse<T>> {
  try {
    const result = await operation();
    return {
      data: (result.data ?? null) as T | null,
      error: result.error ?? null,
    };
  } catch (error) {
    return { data: null, error: error ?? new Error('Request failed') };
  }
}

async function fetchListsFromServer(userId: string): Promise<List[]> {
  const { data, error } = await runQuery<RawList[]>(() =>
    supabase
      .from('lists')
      .select('id, name, created_at, items (id, list_id, text, done, created_at)')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
  );

  if (error) throw error;
  return normalizeLists(data ?? []);
}

function patchItem(
  lists: List[],
  listId: string,
  itemId: string,
  updater: (item: Item) => Item,
): List[] {
  return lists.map((list) => {
    if (list.id !== listId) return list;
    return {
      ...list,
      items: sortItems(
        list.items.map((item) => (item.id === itemId ? updater(item) : item)),
      ),
    };
  });
}

export function ListsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? '';

  const [lists, setLists] = useState<List[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const runFetch = useCallback(
    async (mode: 'initial' | 'refresh'): Promise<string | null> => {
      const requestId = ++requestRef.current;
      if (mode === 'initial') {
        setLoading(true);
        setLoadError(null);
      } else {
        setRefreshing(true);
      }

      try {
        const nextLists = await fetchListsFromServer(userId);
        if (requestId !== requestRef.current) return null;
        setLists(nextLists);
        setLoadError(null);
        return null;
      } catch (error) {
        if (requestId !== requestRef.current) return null;
        const message = mapDataError(
          error,
          mode === 'initial'
            ? 'We couldn’t load your lists. Please try again.'
            : 'We couldn’t refresh your lists. Please try again.',
        );
        if (mode === 'initial') setLoadError(message);
        if (import.meta.env.DEV) console.error(error);
        return message;
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [userId],
  );

  useEffect(() => {
    void runFetch('initial');
    return () => {
      // Invalidate any in-flight request when unmounting (for example on logout).
      requestRef.current += 1;
    };
  }, [runFetch]);

  const retryLoad = useCallback(async () => {
    await runFetch('initial');
  }, [runFetch]);

  const refresh = useCallback(() => runFetch('refresh'), [runFetch]);

  const createList = useCallback(async (rawName: string): Promise<CreateListResult> => {
    const name = rawName.trim();
    const validation = listNameError(name);
    if (validation) return { list: null, error: validation };

    const { data, error } = await runQuery<{ id: string; name: string; created_at: string }>(
      () =>
        supabase
          .from('lists')
          .insert({ name })
          .select('id, name, created_at')
          .single(),
    );

    if (error || !data) {
      if (import.meta.env.DEV) console.error(error);
      return {
        list: null,
        error: mapDataError(error, 'We couldn’t create that list. Please try again.'),
      };
    }

    const row = data;
    const newList: List = {
      id: row.id,
      name: row.name,
      created_at: row.created_at,
      items: [],
    };
    setLists((current) => [...current, newList]);
    return { list: newList, error: null };
  }, []);

  const renameList = useCallback(
    async (listId: string, rawName: string): Promise<string | null> => {
      const name = rawName.trim();
      const validation = listNameError(name);
      if (validation) return validation;

      const { data, error } = await runQuery<{ id: string; name: string }>(() =>
        supabase
          .from('lists')
          .update({ name })
          .eq('id', listId)
          .eq('user_id', userId)
          .select('id, name')
          .maybeSingle(),
      );

      if (error) {
        if (import.meta.env.DEV) console.error(error);
        return mapDataError(error, 'We couldn’t rename that list. Please try again.');
      }
      if (!data) return 'That list no longer exists. It may have been deleted.';

      const row = data;
      setLists((current) =>
        current.map((list) =>
          list.id === listId ? { ...list, name: row.name } : list,
        ),
      );
      return null;
    },
    [userId],
  );

  const deleteList = useCallback(
    async (listId: string): Promise<string | null> => {
      const { error } = await runQuery<unknown>(() =>
        supabase
          .from('lists')
          .delete()
          .eq('id', listId)
          .eq('user_id', userId),
      );

      if (error) {
        if (import.meta.env.DEV) console.error(error);
        return mapDataError(error, 'We couldn’t delete that list. Please try again.');
      }
      setLists((current) => current.filter((list) => list.id !== listId));
      return null;
    },
    [userId],
  );

  const addItem = useCallback(
    async (listId: string, rawText: string): Promise<string | null> => {
      const text = rawText.trim();
      const validation = itemTextError(text);
      if (validation) return validation;

      const { data, error } = await runQuery<Item>(() =>
        supabase
          .from('items')
          .insert({ list_id: listId, text })
          .select('id, list_id, text, done, created_at')
          .single(),
      );

      if (error || !data) {
        if (import.meta.env.DEV) console.error(error);
        return mapDataError(error, 'We couldn’t add that item. Please try again.');
      }

      const row = data;
      setLists((current) =>
        current.map((list) =>
          list.id === listId
            ? { ...list, items: sortItems([...list.items, row]) }
            : list,
        ),
      );
      return null;
    },
    [],
  );

  const setItemDone = useCallback(
    async (listId: string, itemId: string, done: boolean): Promise<string | null> => {
      // Optimistic: the checkbox and open count react immediately.
      setLists((current) =>
        patchItem(current, listId, itemId, (item) => ({ ...item, done })),
      );

      const { data, error } = await runQuery<{ id: string; done: boolean }>(() =>
        supabase
          .from('items')
          .update({ done })
          .eq('id', itemId)
          .eq('list_id', listId)
          .eq('user_id', userId)
          .select('id, done')
          .maybeSingle(),
      );

      if (error || !data) {
        // Roll back so the UI never claims a change was saved when it wasn't.
        setLists((current) =>
          patchItem(current, listId, itemId, (item) => ({ ...item, done: !done })),
        );
        if (import.meta.env.DEV) console.error(error);
        return error
          ? mapDataError(error, 'We couldn’t update that item. Please try again.')
          : 'That item no longer exists. Refresh the list to see the latest version.';
      }
      return null;
    },
    [userId],
  );

  const editItem = useCallback(
    async (listId: string, itemId: string, rawText: string): Promise<string | null> => {
      const text = rawText.trim();
      const validation = itemTextError(text);
      if (validation) return validation;

      const { data, error } = await runQuery<{ id: string; text: string }>(() =>
        supabase
          .from('items')
          .update({ text })
          .eq('id', itemId)
          .eq('list_id', listId)
          .eq('user_id', userId)
          .select('id, text')
          .maybeSingle(),
      );

      if (error) {
        if (import.meta.env.DEV) console.error(error);
        return mapDataError(error, 'We couldn’t save that change. Please try again.');
      }
      if (!data) return 'That item no longer exists. Refresh the list to see the latest version.';

      const row = data;
      setLists((current) =>
        patchItem(current, listId, itemId, (item) => ({ ...item, text: row.text })),
      );
      return null;
    },
    [userId],
  );

  const deleteItem = useCallback(
    async (listId: string, itemId: string): Promise<string | null> => {
      const { error } = await runQuery<unknown>(() =>
        supabase
          .from('items')
          .delete()
          .eq('id', itemId)
          .eq('list_id', listId)
          .eq('user_id', userId),
      );

      if (error) {
        if (import.meta.env.DEV) console.error(error);
        return mapDataError(error, 'We couldn’t delete that item. Please try again.');
      }
      setLists((current) =>
        current.map((list) =>
          list.id === listId
            ? { ...list, items: list.items.filter((item) => item.id !== itemId) }
            : list,
        ),
      );
      return null;
    },
    [userId],
  );

  const value = useMemo<ListsContextValue>(
    () => ({
      lists,
      loading,
      refreshing,
      loadError,
      retryLoad,
      refresh,
      createList,
      renameList,
      deleteList,
      addItem,
      setItemDone,
      editItem,
      deleteItem,
    }),
    [
      lists,
      loading,
      refreshing,
      loadError,
      retryLoad,
      refresh,
      createList,
      renameList,
      deleteList,
      addItem,
      setItemDone,
      editItem,
      deleteItem,
    ],
  );

  return <ListsContext.Provider value={value}>{children}</ListsContext.Provider>;
}

export function useLists(): ListsContextValue {
  const context = useContext(ListsContext);
  if (!context) throw new Error('useLists must be used inside <ListsProvider>');
  return context;
}
