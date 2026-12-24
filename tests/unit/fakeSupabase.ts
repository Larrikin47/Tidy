/**
 * In-memory stand-in for the small slice of the Supabase client that Tidy uses.
 *
 * It intentionally enforces ownership like the real Row Level Security policies
 * do, so UI tests can verify both the happy path and the isolation boundaries
 * without needing a live backend. The real SQL policies are verified against a
 * deployed Supabase project by tests/e2e/isolation.spec.ts.
 */

export type FakeUser = {
  id: string;
  email: string;
  password: string;
};

export type FakeSession = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: 'bearer';
  user: { id: string; email: string };
};

export type FakeAuthError = {
  name: string;
  message: string;
  code?: string;
  status?: number;
};

type AuthFailureKind = 'signIn' | 'signUp' | 'signOut';
type DataAction = 'select' | 'insert' | 'update' | 'delete';
type QueryMode = 'many' | 'single' | 'maybeSingle';

type ListRow = {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
};

type ItemRow = {
  id: string;
  user_id: string;
  list_id: string;
  text: string;
  done: boolean;
  created_at: string;
};

export type DataCall = {
  table: string;
  action: DataAction;
  columns: string;
  payload: Record<string, unknown> | null;
  filters: Array<[string, unknown]>;
  mode: QueryMode;
};

type AuthCallback = (event: string, session: FakeSession | null) => void;

type QueryResult = { data: unknown; error: unknown };

const BASE_TIME = Date.parse('2026-01-01T00:00:00.000Z');

function matchesFilters(row: Record<string, unknown>, filters: Array<[string, unknown]>) {
  return filters.every(([column, value]) => row[column] === value);
}

export class FakeSupabase {
  users = new Map<string, FakeUser>();
  lists: ListRow[] = [];
  items: ItemRow[] = [];
  session: FakeSession | null = null;
  dataCalls: DataCall[] = [];

  private listeners = new Set<AuthCallback>();
  private authFailures: Record<AuthFailureKind, FakeAuthError[]> = {
    signIn: [],
    signUp: [],
    signOut: [],
  };
  private dataFailures: Record<DataAction, unknown[]> = {
    select: [],
    insert: [],
    update: [],
    delete: [],
  };
  private counter = 0;
  private seededUsers = 0;

  from(table: string) {
    return new FakeQuery(this, table);
  }

  readonly auth = {
    getSession: async () => ({ data: { session: this.session }, error: null }),

    onAuthStateChange: (callback: AuthCallback) => {
      this.listeners.add(callback);
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              this.listeners.delete(callback);
            },
          },
        },
      };
    },

    signInWithPassword: async (credentials: { email: string; password: string }) => {
      const failure = this.authFailures.signIn.shift();
      if (failure) {
        return { data: { user: null, session: null }, error: failure };
      }

      const email = credentials.email.trim().toLowerCase();
      const user = [...this.users.values()].find((entry) => entry.email === email);
      if (!user || user.password !== credentials.password) {
        return {
          data: { user: null, session: null },
          error: {
            name: 'AuthApiError',
            message: 'Invalid login credentials',
            code: 'invalid_credentials',
            status: 400,
          } satisfies FakeAuthError,
        };
      }

      this.startSession(user);
      return {
        data: { user: { id: user.id, email: user.email }, session: this.session },
        error: null,
      };
    },

    signUp: async (credentials: { email: string; password: string }) => {
      const failure = this.authFailures.signUp.shift();
      if (failure) {
        return { data: { user: null, session: null }, error: failure };
      }

      const email = credentials.email.trim().toLowerCase();
      if ([...this.users.values()].some((entry) => entry.email === email)) {
        return {
          data: { user: null, session: null },
          error: {
            name: 'AuthApiError',
            message: 'User already registered',
            code: 'user_already_exists',
            status: 422,
          } satisfies FakeAuthError,
        };
      }

      const user = this.createUser(email, credentials.password);
      this.startSession(user);
      return {
        data: { user: { id: user.id, email: user.email }, session: this.session },
        error: null,
      };
    },

    signOut: async (options?: { scope?: 'global' | 'local' | 'others' }) => {
      if (options?.scope !== 'local') {
        const failure = this.authFailures.signOut.shift();
        if (failure) return { error: failure };
      }
      this.session = null;
      this.emit('SIGNED_OUT');
      return { error: null };
    },
  };

  reset() {
    this.users.clear();
    this.lists = [];
    this.items = [];
    this.session = null;
    this.dataCalls = [];
    this.listeners.clear();
    this.authFailures = { signIn: [], signUp: [], signOut: [] };
    this.dataFailures = { select: [], insert: [], update: [], delete: [] };
    this.counter = 0;
    this.seededUsers = 0;
  }

  /** Creates an account without signing it in. */
  seedUser(email: string, password = 'password123'): FakeUser {
    const normalized = email.trim().toLowerCase();
    const existing = [...this.users.values()].find((entry) => entry.email === normalized);
    if (existing) return existing;
    return this.createUser(normalized, password);
  }

  /** Switches the active session, as if resuming a persisted login. */
  setSessionFor(email: string) {
    const user = [...this.users.values()].find((entry) => entry.email === email);
    if (!user) throw new Error(`No seeded user with email ${email}`);
    this.startSession(user);
  }

  seedList(email: string, name: string, id?: string): ListRow {
    const user = [...this.users.values()].find((entry) => entry.email === email);
    if (!user) throw new Error(`No seeded user with email ${email}`);
    const row: ListRow = {
      id: id ?? `seeded-list-${++this.counter}`,
      user_id: user.id,
      name,
      created_at: this.nextTimestamp(),
    };
    this.lists.push(row);
    return row;
  }

  seedItem(email: string, listId: string, text: string, done = false): ItemRow {
    const user = [...this.users.values()].find((entry) => entry.email === email);
    if (!user) throw new Error(`No seeded user with email ${email}`);
    const row: ItemRow = {
      id: `seeded-item-${++this.counter}`,
      user_id: user.id,
      list_id: listId,
      text,
      done,
      created_at: this.nextTimestamp(),
    };
    this.items.push(row);
    return row;
  }

  queueAuthError(kind: AuthFailureKind, error: FakeAuthError) {
    this.authFailures[kind].push(error);
  }

  /** Queues an error returned as `{ error }` from the next matching data call. */
  queueDataError(action: DataAction, error: unknown) {
    this.dataFailures[action].push(error);
  }

  /** Queues a rejected promise from the next matching data call. */
  queueDataThrow(action: DataAction, error: Error) {
    this.dataFailures[action].push({ __throw: error });
  }

  private createUser(email: string, password: string): FakeUser {
    this.seededUsers += 1;
    const user: FakeUser = {
      id: `user-${this.seededUsers}`,
      email,
      password,
    };
    this.users.set(user.id, user);
    return user;
  }

  private startSession(user: FakeUser) {
    this.session = {
      access_token: `access-token-${user.id}`,
      refresh_token: `refresh-token-${user.id}`,
      expires_in: 3600,
      token_type: 'bearer',
      user: { id: user.id, email: user.email },
    };
    this.emit('SIGNED_IN');
  }

  private emit(event: string) {
    for (const listener of [...this.listeners]) {
      listener(event, this.session);
    }
  }

  private nextTimestamp() {
    this.counter += 1;
    return new Date(BASE_TIME + this.counter * 1000).toISOString();
  }

  private takeDataFailure(action: DataAction) {
    const failure = this.dataFailures[action].shift();
    if (failure && typeof failure === 'object' && '__throw' in failure) {
      throw (failure as { __throw: Error }).__throw;
    }
    return failure;
  }

  /** Executes a fake PostgREST query. Called by FakeQuery. */
  execute(
    query: {
      table: string;
      action: DataAction;
      columns: string;
      payload: Record<string, unknown> | null;
      filters: Array<[string, unknown]>;
      mode: QueryMode;
      order: { column: string; ascending: boolean } | null;
      returning: boolean;
    },
    rawPayload: Record<string, unknown> | null,
  ): QueryResult {
    const call: DataCall = {
      table: query.table,
      action: query.action,
      columns: query.columns,
      payload: rawPayload,
      filters: [...query.filters],
      mode: query.mode,
    };
    this.dataCalls.push(call);

    const failure = this.takeDataFailure(query.action);
    if (failure) return { data: null, error: failure };

    const userId = this.session?.user.id ?? null;
    if (!userId) {
      return {
        data: null,
        error: { message: 'permission denied for table', code: '42501' },
      };
    }

    if (query.table === 'lists') {
      return this.executeLists(query, userId);
    }
    if (query.table === 'items') {
      return this.executeItems(query, userId, rawPayload);
    }
    return { data: null, error: { message: `Unknown table ${query.table}` } };
  }

  private executeLists(
    query: {
      action: DataAction;
      columns: string;
      payload: Record<string, unknown> | null;
      filters: Array<[string, unknown]>;
      mode: QueryMode;
      order: { column: string; ascending: boolean } | null;
      returning: boolean;
    },
    userId: string,
  ): QueryResult {
    if (query.action === 'select') {
      let rows = this.lists.filter(
        (row) => row.user_id === userId && matchesFilters(row, query.filters),
      );
      if (query.order) {
        const direction = query.order.ascending ? 1 : -1;
        rows = [...rows].sort(
          (a, b) =>
            direction *
            (Date.parse(a.created_at) - Date.parse(b.created_at) ||
              a.id.localeCompare(b.id)),
        );
      }
      const includeItems = query.columns.includes('items');
      const data = rows.map((row) => ({
        id: row.id,
        name: row.name,
        created_at: row.created_at,
        ...(includeItems
          ? {
              items: this.items
                .filter((item) => item.list_id === row.id && item.user_id === userId)
                .sort(
                  (a, b) =>
                    Date.parse(a.created_at) - Date.parse(b.created_at) ||
                    a.id.localeCompare(b.id),
                )
                .map((item) => this.publicItem(item)),
            }
          : {}),
      }));
      return this.finish(data, query.mode, query.action, query.returning);
    }

    if (query.action === 'insert') {
      const row: ListRow = {
        id: `list-${++this.counter}`,
        user_id: userId,
        name: String(query.payload?.name ?? ''),
        created_at: this.nextTimestamp(),
      };
      this.lists.push(row);
      return this.finish(
        [{ id: row.id, name: row.name, created_at: row.created_at }],
        query.mode,
        query.action,
        query.returning,
      );
    }

    if (query.action === 'update') {
      const rows = this.lists.filter(
        (row) => row.user_id === userId && matchesFilters(row, query.filters),
      );
      for (const row of rows) {
        if (typeof query.payload?.name === 'string') row.name = query.payload.name;
      }
      return this.finish(
        rows.map((row) => ({ id: row.id, name: row.name })),
        query.mode,
        query.action,
        query.returning,
      );
    }

    const rows = this.lists.filter(
      (row) => row.user_id === userId && matchesFilters(row, query.filters),
    );
    const removedIds = new Set(rows.map((row) => row.id));
    this.lists = this.lists.filter((row) => !removedIds.has(row.id));
    this.items = this.items.filter((item) => !removedIds.has(item.list_id));
    return this.finish(
      rows.map((row) => ({ id: row.id, name: row.name, created_at: row.created_at })),
      query.mode,
      query.action,
      query.returning,
    );
  }

  private executeItems(
    query: {
      action: DataAction;
      columns: string;
      payload: Record<string, unknown> | null;
      filters: Array<[string, unknown]>;
      mode: QueryMode;
      order: { column: string; ascending: boolean } | null;
      returning: boolean;
    },
    userId: string,
    rawPayload: Record<string, unknown> | null,
  ): QueryResult {
    if (query.action === 'select') {
      const data = this.items
        .filter((row) => row.user_id === userId && matchesFilters(row, query.filters))
        .map((item) => this.publicItem(item));
      return this.finish(data, query.mode, query.action, query.returning);
    }

    if (query.action === 'insert') {
      const listId = String(rawPayload?.list_id ?? '');
      const parent = this.lists.find(
        (row) => row.id === listId && row.user_id === userId,
      );
      if (!parent) {
        return {
          data: null,
          error: {
            message: 'new row violates row-level security policy for table "items"',
            code: '42501',
          },
        };
      }
      const row: ItemRow = {
        id: `item-${++this.counter}`,
        user_id: userId,
        list_id: listId,
        text: String(rawPayload?.text ?? ''),
        done: false,
        created_at: this.nextTimestamp(),
      };
      this.items.push(row);
      return this.finish(
        [this.publicItem(row)],
        query.mode,
        query.action,
        query.returning,
      );
    }

    if (query.action === 'update') {
      const rows = this.items.filter(
        (row) => row.user_id === userId && matchesFilters(row, query.filters),
      );
      for (const row of rows) {
        if (typeof query.payload?.text === 'string') row.text = query.payload.text;
        if (typeof query.payload?.done === 'boolean') row.done = query.payload.done;
      }
      return this.finish(
        rows.map((row) => this.publicItem(row)),
        query.mode,
        query.action,
        query.returning,
      );
    }

    const rows = this.items.filter(
      (row) => row.user_id === userId && matchesFilters(row, query.filters),
    );
    const removedIds = new Set(rows.map((row) => row.id));
    this.items = this.items.filter((row) => !removedIds.has(row.id));
    return this.finish(
      rows.map((row) => this.publicItem(row)),
      query.mode,
      query.action,
      query.returning,
    );
  }

  private publicItem(row: ItemRow) {
    return {
      id: row.id,
      list_id: row.list_id,
      text: row.text,
      done: row.done,
      created_at: row.created_at,
    };
  }

  private finish(
    data: unknown[],
    mode: QueryMode,
    action: DataAction,
    returning: boolean,
  ): QueryResult {
    if (mode === 'single' || mode === 'maybeSingle') {
      if (data.length === 1) return { data: data[0], error: null };
      if (mode === 'maybeSingle' && data.length === 0) {
        return { data: null, error: null };
      }
      return {
        data: null,
        error: {
          message: `Expected one row, received ${data.length}`,
          code: 'PGRST116',
        },
      };
    }

    if (action === 'select' || returning) {
      return { data, error: null };
    }
    return { data: null, error: null };
  }
}

type QueryState = {
  table: string;
  action: DataAction | null;
  columns: string;
  payload: Record<string, unknown> | null;
  filters: Array<[string, unknown]>;
  mode: QueryMode;
  order: { column: string; ascending: boolean } | null;
  returning: boolean;
};

/**
 * Chainable query builder with the subset of PostgREST methods used by Tidy.
 * Awaiting the builder runs the query, just like the real client.
 */
export class FakeQuery implements PromiseLike<QueryResult> {
  private state: QueryState;

  constructor(
    private readonly fake: FakeSupabase,
    table: string,
  ) {
    this.state = {
      table,
      action: null,
      columns: '',
      payload: null,
      filters: [],
      mode: 'many',
      order: null,
      returning: false,
    };
  }

  select(columns = '*') {
    if (this.state.action === null) this.state.action = 'select';
    else this.state.returning = true;
    this.state.columns = columns;
    return this;
  }

  insert(payload: Record<string, unknown>) {
    this.state.action = 'insert';
    this.state.payload = payload;
    return this;
  }

  update(payload: Record<string, unknown>) {
    this.state.action = 'update';
    this.state.payload = payload;
    return this;
  }

  delete() {
    this.state.action = 'delete';
    return this;
  }

  eq(column: string, value: unknown) {
    this.state.filters.push([column, value]);
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.state.order = { column, ascending: options?.ascending ?? true };
    return this;
  }

  single() {
    this.state.mode = 'single';
    return this;
  }

  maybeSingle() {
    this.state.mode = 'maybeSingle';
    return this;
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    const action = this.state.action ?? 'select';
    let result: QueryResult;
    try {
      result = this.fake.execute(
        {
          table: this.state.table,
          action,
          columns: this.state.columns,
          payload: this.state.payload,
          filters: this.state.filters,
          mode: this.state.mode,
          order: this.state.order,
          returning: this.state.returning,
        },
        this.state.payload,
      );
    } catch (error) {
      return Promise.reject(error).then(onfulfilled, onrejected);
    }
    return Promise.resolve(result).then(onfulfilled, onrejected);
  }
}

export const fake = new FakeSupabase();
