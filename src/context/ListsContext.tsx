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
import type { Item, List, RawList, RawShare } from '../types';
import { buildReorderIds, normalizeLists, sortItems } from '../lib/lists';
import {
  dueDateError,
  emailError,
  itemTextError,
  listNameError,
  normalizeEmail,
} from '../lib/validation';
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
  addItem: (listId: string, text: string, dueDate?: string | null) => Promise<string | null>;
  setItemDone: (listId: string, itemId: string, done: boolean) => Promise<string | null>;
  editItem: (
    listId: string,
    itemId: string,
    text: string,
    dueDate?: string | null,
  ) => Promise<string | null>;
  deleteItem: (listId: string, itemId: string) => Promise<string | null>;
  clearCompleted: (listId: string) => Promise<string | null>;
  reorderItems: (listId: string, orderedOpenIds: string[]) => Promise<string | null>;
  shareList: (listId: string, email: string) => Promise<string | null>;
  removeShare: (listId: string, memberUserId: string) => Promise<string | null>;
};

const ListsContext = createContext<ListsContextValue | null>(null);

type QueryResponse<T> = { data: T | null; error: unknown };
type QueryLike = PromiseLike<{ data: unknown; error: unknown }>;

const LIST_SELECT =
  'id, name, created_at, user_id, items (id, list_id, text, done, due_date, position, created_at), list_shares (user_id, email, created_at)';
const ITEM_SELECT = 'id, list_id, text, done, due_date, position, created_at';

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

function normalizeFromDate(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim();
  return value ? value : null;
}

function shareStatusMessage(status: string): string {
  switch (status) {
    case 'already_shared':
      return 'That person already has access to this list.';
    case 'not_found':
      return 'No Tidy account uses that email. Ask them to create an account first.';
    case 'self':
      return 'You already own this list.';
    case 'invalid_email':
      return 'Enter a valid email address.';
    case 'not_owner':
      return 'Only the list owner can manage sharing.';
    default:
      return 'We couldn’t share that list right now. Please try again.';
  }
}

async function fetchListsFromServer(userId: string): Promise<List[]> {
  const { data, error } = await runQuery<RawList[]>(() =>
    supabase
      .from('lists')
      .select(LIST_SELECT)
      .order('created_at', { ascending: true }),
  );

  if (error) throw error;
  const normalized = normalizeLists(data ?? []);
  if (!userId) return [];
  // Defense in depth: the database already limits rows through RLS, and this
  // extra client check drops anything that is neither owned by nor shared with
  // the signed-in user.
  return normalized.filter(
    (list) =>
      list.user_id === userId ||
      list.shares.some((share) => share.user_id === userId),
  );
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

function sortShares(shares: RawShare[]): RawShare[] {
  return [...shares]
    .map((share) => ({
      user_id: share.user_id,
      email: share.email,
      created_at: share.created_at,
    }))
    .sort((a, b) => a.email.localeCompare(b.email));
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

  const createList = useCallback(
    async (rawName: string): Promise<CreateListResult> => {
      const name = rawName.trim();
      const validation = listNameError(name);
      if (validation) return { list: null, error: validation };

      const { data, error } = await runQuery<{
        id: string;
        name: string;
        created_at: string;
        user_id: string;
      }>(() =>
        supabase
          .from('lists')
          .insert({ name })
          .select('id, name, created_at, user_id')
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
        user_id: row.user_id ?? userId,
        shares: [],
        items: [],
      };
      setLists((current) => [...current, newList]);
      return { list: newList, error: null };
    },
    [userId],
  );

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
      if (!data) {
        return 'That list no longer exists, or only its owner can rename it.';
      }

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
    async (
      listId: string,
      rawText: string,
      rawDueDate: string | null = null,
    ): Promise<string | null> => {
      const text = rawText.trim();
      const validation = itemTextError(text) ?? dueDateError(rawDueDate);
      if (validation) return validation;

      const { data, error } = await runQuery<Item>(() =>
        supabase
          .from('items')
          .insert({
            list_id: listId,
            text,
            due_date: normalizeFromDate(rawDueDate),
          })
          .select(ITEM_SELECT)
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
    [],
  );

  const editItem = useCallback(
    async (
      listId: string,
      itemId: string,
      rawText: string,
      rawDueDate: string | null = null,
    ): Promise<string | null> => {
      const text = rawText.trim();
      const validation = itemTextError(text) ?? dueDateError(rawDueDate);
      if (validation) return validation;

      const due = normalizeFromDate(rawDueDate);
      const { data, error } = await runQuery<{
        id: string;
        text: string;
        due_date: string | null;
      }>(() =>
        supabase
          .from('items')
          .update({ text, due_date: due })
          .eq('id', itemId)
          .eq('list_id', listId)
          .select('id, text, due_date')
          .maybeSingle(),
      );

      if (error) {
        if (import.meta.env.DEV) console.error(error);
        return mapDataError(error, 'We couldn’t save that change. Please try again.');
      }
      if (!data) return 'That item no longer exists. Refresh the list to see the latest version.';

      const row = data;
      setLists((current) =>
        patchItem(current, listId, itemId, (item) => ({
          ...item,
          text: row.text,
          due_date: row.due_date ?? due,
        })),
      );
      return null;
    },
    [],
  );

  const deleteItem = useCallback(
    async (listId: string, itemId: string): Promise<string | null> => {
      const { error } = await runQuery<unknown>(() =>
        supabase
          .from('items')
          .delete()
          .eq('id', itemId)
          .eq('list_id', listId),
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
    [],
  );

  const clearCompleted = useCallback(
    async (listId: string): Promise<string | null> => {
      const { data, error } = await runQuery<Array<{ id: string }>>(() =>
        supabase
          .from('items')
          .delete()
          .eq('list_id', listId)
          .eq('done', true)
          .select('id'),
      );

      if (error) {
        if (import.meta.env.DEV) console.error(error);
        return mapDataError(error, 'We couldn’t clear completed items. Please try again.');
      }

      const removedIds = new Set((data ?? []).map((row) => row.id));
      if (removedIds.size === 0) return null;
      setLists((current) =>
        current.map((list) =>
          list.id === listId
            ? { ...list, items: list.items.filter((item) => !removedIds.has(item.id)) }
            : list,
        ),
      );
      return null;
    },
    [],
  );

  const reorderItems = useCallback(
    async (listId: string, orderedOpenIds: string[]): Promise<string | null> => {
      const target = lists.find((list) => list.id === listId);
      if (!target) {
        return 'That list no longer exists. Refresh the list to see the latest version.';
      }
      if (target.items.length <= 1) return null;

      const fullOrder = buildReorderIds(target.items, orderedOpenIds);
      const newPositions = new Map(
        fullOrder.map((id, index) => [id, (index + 1) * 1000] as const),
      );
      const oldPositions = new Map(
        target.items.map((item) => [item.id, item.position] as const),
      );
      const unchanged = target.items.every(
        (item) => newPositions.get(item.id) === item.position,
      );
      if (unchanged) return null;

      // Optimistic: open items reorder immediately, with rollback on failure.
      setLists((current) =>
        current.map((list) =>
          list.id === listId
            ? {
                ...list,
                items: sortItems(
                  list.items.map((item) => ({
                    ...item,
                    position: newPositions.get(item.id) ?? item.position,
                  })),
                ),
              }
            : list,
        ),
      );

      const { data, error } = await runQuery<boolean>(() =>
        supabase.rpc('reorder_items', {
          target_list_id: listId,
          item_ids: fullOrder,
        }),
      );

      if (error || data !== true) {
        setLists((current) =>
          current.map((list) =>
            list.id === listId
              ? {
                  ...list,
                  items: sortItems(
                    list.items.map((item) => ({
                      ...item,
                      position: oldPositions.get(item.id) ?? item.position,
                    })),
                  ),
                }
              : list,
          ),
        );
        if (import.meta.env.DEV) console.error(error ?? 'reorder_items returned false');
        return mapDataError(
          error,
          'We couldn’t save the new order. Please try again.',
        );
      }
      return null;
    },
    [lists],
  );

  const shareList = useCallback(
    async (listId: string, rawEmail: string): Promise<string | null> => {
      const email = normalizeEmail(rawEmail);
      const validation = emailError(email);
      if (validation) return validation;

      const { data, error } = await runQuery<string>(() =>
        supabase.rpc('share_list', {
          target_list_id: listId,
          invitee_email: email,
        }),
      );

      if (error) {
        if (import.meta.env.DEV) console.error(error);
        return mapDataError(error, 'We couldn’t share that list right now. Please try again.');
      }
      if (data !== 'shared') return shareStatusMessage(String(data ?? ''));

      const sharesResult = await runQuery<RawShare[]>(() =>
        supabase
          .from('list_shares')
          .select('user_id, email, created_at')
          .eq('list_id', listId),
      );
      if (sharesResult.error || !sharesResult.data) {
        if (import.meta.env.DEV) console.error(sharesResult.error);
        return 'Access was shared, but we couldn’t refresh the list. Reload to see who has access.';
      }

      const shares = sortShares(sharesResult.data);
      setLists((current) =>
        current.map((list) => (list.id === listId ? { ...list, shares } : list)),
      );
      return null;
    },
    [],
  );

  const removeShare = useCallback(
    async (listId: string, memberUserId: string): Promise<string | null> => {
      const { data, error } = await runQuery<boolean>(() =>
        supabase.rpc('unshare_list', {
          target_list_id: listId,
          member_user_id: memberUserId,
        }),
      );

      if (error) {
        if (import.meta.env.DEV) console.error(error);
        return mapDataError(error, 'We couldn’t remove access right now. Please try again.');
      }
      if (data !== true) {
        return 'That person no longer has access. Refresh the list to see the latest changes.';
      }

      setLists((current) =>
        current.map((list) =>
          list.id === listId
            ? { ...list, shares: list.shares.filter((share) => share.user_id !== memberUserId) }
            : list,
        ),
      );
      return null;
    },
    [],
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
      clearCompleted,
      reorderItems,
      shareList,
      removeShare,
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
      clearCompleted,
      reorderItems,
      shareList,
      removeShare,
    ],
  );

  return <ListsContext.Provider value={value}>{children}</ListsContext.Provider>;
}

export function useLists(): ListsContextValue {
  const context = useContext(ListsContext);
  if (!context) throw new Error('useLists must be used inside <ListsProvider>');
  return context;
}
