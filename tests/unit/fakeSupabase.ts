/**
 * In-memory stand-in for the small slice of the Supabase client that Tidy uses.
 *
 * It intentionally mirrors migration 0002: least-privilege column grants, RLS
 * for owners and collaborators, read-only `list_shares`, and the sharing /
 * reordering RPCs. UI tests can therefore exercise happy paths, rollbacks and
 * isolation boundaries without a live backend. The real SQL policies are
 * verified against the Supabase project by tests/e2e/isolation.spec.ts.
 */

export type FakeUser = {
  id: string;
  email: string;
  password: string;
  confirmed: boolean;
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

type AuthFailureKind =
  | 'signIn'
  | 'signUp'
  | 'signOut'
  | 'resend'
  | 'resetPasswordForEmail'
  | 'updateUser'
  | 'verifyOtp'
  | 'exchangeCodeForSession';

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
  due_date: string | null;
  position: number;
  created_at: string;
};

export type ShareRow = {
  list_id: string;
  user_id: string;
  email: string;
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

export type RpcCall = {
  name: string;
  args: Record<string, unknown> | null;
};

type AuthCallback = (event: string, session: FakeSession | null) => void;

type QueryResult = { data: unknown; error: unknown };

const BASE_TIME = Date.parse('2026-01-01T00:00:00.000Z');
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const LIST_INSERT_COLUMNS = new Set(['name']);
const LIST_UPDATE_COLUMNS = new Set(['name']);
const ITEM_INSERT_COLUMNS = new Set(['list_id', 'text', 'due_date']);
const ITEM_UPDATE_COLUMNS = new Set(['text', 'done', 'due_date']);

function matchesFilters(row: Record<string, unknown>, filters: Array<[string, unknown]>) {
  return filters.every(([column, value]) => row[column] === value);
}

function extraColumns(
  payload: Record<string, unknown> | null,
  allowed: Set<string>,
): string[] {
  return Object.keys(payload ?? {}).filter((key) => !allowed.has(key));
}

function permissionDenied(table: string): FakeAuthError {
  return {
    name: 'PostgrestError',
    message: `permission denied for table ${table}`,
    code: '42501',
    status: 403,
  };
}

export class FakeSupabase {
  users = new Map<string, FakeUser>();
  lists: ListRow[] = [];
  items: ItemRow[] = [];
  shares: ShareRow[] = [];
  session: FakeSession | null = null;
  dataCalls: DataCall[] = [];
  rpcCalls: RpcCall[] = [];
  authCalls: Array<{ method: string; args: unknown[] }> = [];

  /**
   * When true, signUp creates an unconfirmed account with no session (the
   * confirmation-required auth flow). Defaults to false to mirror the live
   * project where email confirmation is disabled.
   */
  requireEmailConfirmation = false;
  /** Account that the next OTP / PKCE email-link exchange signs in. */
  pendingEmailLink: string | null = null;

  private listeners = new Set<AuthCallback>();
  private authFailures: Record<AuthFailureKind, FakeAuthError[]> = {
    signIn: [],
    signUp: [],
    signOut: [],
    resend: [],
    resetPasswordForEmail: [],
    updateUser: [],
    verifyOtp: [],
    exchangeCodeForSession: [],
  };
  private dataFailures: Record<DataAction, unknown[]> = {
    select: [],
    insert: [],
    update: [],
    delete: [],
  };
  private rpcFailures = new Map<string, unknown[]>();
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
      this.logAuth('signInWithPassword', [credentials]);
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

      if (!user.confirmed) {
        return {
          data: { user: null, session: null },
          error: {
            name: 'AuthApiError',
            message: 'Email not confirmed',
            code: 'email_not_confirmed',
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

    signUp: async (credentials: {
      email: string;
      password: string;
      options?: { emailRedirectTo?: string };
    }) => {
      this.logAuth('signUp', [credentials]);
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

      const user = this.createUser(email, credentials.password, !this.requireEmailConfirmation);
      if (this.requireEmailConfirmation) {
        this.pendingEmailLink = user.email;
        return {
          data: { user: { id: user.id, email: user.email }, session: null },
          error: null,
        };
      }

      this.startSession(user);
      return {
        data: { user: { id: user.id, email: user.email }, session: this.session },
        error: null,
      };
    },

    signOut: async (options?: { scope?: 'global' | 'local' | 'others' }) => {
      this.logAuth('signOut', [options]);
      if (options?.scope !== 'local') {
        const failure = this.authFailures.signOut.shift();
        if (failure) return { error: failure };
      }
      this.session = null;
      this.emit('SIGNED_OUT');
      return { error: null };
    },

    resend: async (params: {
      type: 'signup' | 'email_change';
      email: string;
      options?: { emailRedirectTo?: string };
    }) => {
      this.logAuth('resend', [params]);
      const failure = this.authFailures.resend.shift();
      if (failure) return { data: null, error: failure };

      const email = params.email.trim().toLowerCase();
      const user = [...this.users.values()].find((entry) => entry.email === email);
      if (!user) {
        return {
          data: null,
          error: {
            name: 'AuthApiError',
            message: 'User not found',
            code: 'user_not_found',
            status: 404,
          } satisfies FakeAuthError,
        };
      }
      if (user.confirmed) {
        return {
          data: null,
          error: {
            name: 'AuthApiError',
            message: 'User already confirmed',
            code: 'user_already_exists',
            status: 422,
          } satisfies FakeAuthError,
        };
      }
      this.pendingEmailLink = user.email;
      return { data: {}, error: null };
    },

    resetPasswordForEmail: async (
      email: string,
      options?: { redirectTo?: string },
    ) => {
      this.logAuth('resetPasswordForEmail', [email, options]);
      const failure = this.authFailures.resetPasswordForEmail.shift();
      if (failure) return { data: null, error: failure };

      // Supabase does not reveal whether an account exists for the address.
      const normalized = email.trim().toLowerCase();
      const user = [...this.users.values()].find((entry) => entry.email === normalized);
      if (user) this.pendingEmailLink = user.email;
      return { data: {}, error: null };
    },

    updateUser: async (attributes: { password?: string }) => {
      this.logAuth('updateUser', [attributes]);
      const failure = this.authFailures.updateUser.shift();
      if (failure) return { data: { user: null }, error: failure };

      const current = this.session
        ? this.users.get(this.session.user.id)
        : undefined;
      if (!current) {
        return {
          data: { user: null },
          error: {
            name: 'AuthSessionMissingError',
            message: 'Auth session missing!',
            status: 400,
          } satisfies FakeAuthError,
        };
      }
      if (attributes.password && attributes.password === current.password) {
        return {
          data: { user: null },
          error: {
            name: 'AuthApiError',
            message: 'New password should be different from the old password.',
            code: 'same_password',
            status: 422,
          } satisfies FakeAuthError,
        };
      }
      if (typeof attributes.password === 'string') {
        current.password = attributes.password;
      }
      return {
        data: { user: { id: current.id, email: current.email } },
        error: null,
      };
    },

    verifyOtp: async (params: {
      token_hash: string;
      type?: string;
      email?: string;
    }) => {
      this.logAuth('verifyOtp', [params]);
      const failure = this.authFailures.verifyOtp.shift();
      if (failure) return { data: { user: null, session: null }, error: failure };

      const email = (params.email ?? this.pendingEmailLink ?? '').trim().toLowerCase();
      const user = [...this.users.values()].find((entry) => entry.email === email);
      if (!params.token_hash || params.token_hash === 'expired-token' || !user) {
        return {
          data: { user: null, session: null },
          error: {
            name: 'AuthApiError',
            message: 'Token has expired or is invalid',
            code: 'otp_expired',
            status: 403,
          } satisfies FakeAuthError,
        };
      }
      user.confirmed = true;
      this.pendingEmailLink = null;
      this.startSession(user);
      return {
        data: { user: { id: user.id, email: user.email }, session: this.session },
        error: null,
      };
    },

    exchangeCodeForSession: async (code: string) => {
      this.logAuth('exchangeCodeForSession', [code]);
      const failure = this.authFailures.exchangeCodeForSession.shift();
      if (failure) return { data: { user: null, session: null }, error: failure };

      const email = (this.pendingEmailLink ?? '').trim().toLowerCase();
      const user = [...this.users.values()].find((entry) => entry.email === email);
      if (!code || code === 'expired-code' || !user) {
        return {
          data: { user: null, session: null },
          error: {
            name: 'AuthApiError',
            message: 'Unable to exchange external code',
            code: 'flow_state_not_found',
            status: 400,
          } satisfies FakeAuthError,
        };
      }
      user.confirmed = true;
      this.pendingEmailLink = null;
      this.startSession(user);
      return {
        data: { user: { id: user.id, email: user.email }, session: this.session },
        error: null,
      };
    },
  };

  /** Calls a fake Postgres RPC and records it in `rpcCalls`. */
  async rpc(
    name: string,
    args: Record<string, unknown> | null = {},
  ): Promise<QueryResult> {
    this.rpcCalls.push({ name, args });
    const failure = this.takeRpcFailure(name);
    if (failure) return { data: null, error: failure };

    const caller = this.session?.user.id ?? null;
    if (name === 'share_list') {
      return { data: this.shareList(caller, args ?? {}), error: null };
    }
    if (name === 'unshare_list') {
      return { data: this.unshareList(caller, args ?? {}), error: null };
    }
    if (name === 'reorder_items') {
      return { data: this.reorderItems(caller, args ?? {}), error: null };
    }
    return {
      data: null,
      error: { message: `Unknown RPC ${name}`, code: 'PGRST202' },
    };
  }

  reset() {
    this.users.clear();
    this.lists = [];
    this.items = [];
    this.shares = [];
    this.session = null;
    this.dataCalls = [];
    this.rpcCalls = [];
    this.authCalls = [];
    this.listeners.clear();
    this.authFailures = {
      signIn: [],
      signUp: [],
      signOut: [],
      resend: [],
      resetPasswordForEmail: [],
      updateUser: [],
      verifyOtp: [],
      exchangeCodeForSession: [],
    };
    this.dataFailures = { select: [], insert: [], update: [], delete: [] };
    this.rpcFailures.clear();
    this.counter = 0;
    this.seededUsers = 0;
    this.requireEmailConfirmation = false;
    this.pendingEmailLink = null;
  }

  /** Creates a confirmed account without signing it in. */
  seedUser(email: string, password = 'password123'): FakeUser {
    const normalized = email.trim().toLowerCase();
    const existing = [...this.users.values()].find((entry) => entry.email === normalized);
    if (existing) return existing;
    return this.createUser(normalized, password, true);
  }

  /** Creates an account that still needs to follow its confirmation link. */
  seedUnconfirmedUser(email: string, password = 'password123'): FakeUser {
    const normalized = email.trim().toLowerCase();
    const existing = [...this.users.values()].find((entry) => entry.email === normalized);
    if (existing) return existing;
    const user = this.createUser(normalized, password, false);
    this.pendingEmailLink = user.email;
    return user;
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

  seedItem(
    email: string,
    listId: string,
    text: string,
    done = false,
    dueDate: string | null = null,
  ): ItemRow {
    const user = [...this.users.values()].find((entry) => entry.email === email);
    if (!user) throw new Error(`No seeded user with email ${email}`);
    const row: ItemRow = {
      id: `seeded-item-${++this.counter}`,
      user_id: user.id,
      list_id: listId,
      text,
      done,
      due_date: dueDate,
      position: this.nextPosition(listId),
      created_at: this.nextTimestamp(),
    };
    this.items.push(row);
    return row;
  }

  /** Grants a collaborator access directly (bypassing the RPC for setup). */
  seedShare(ownerEmail: string, listId: string, memberEmail: string): ShareRow {
    const owner = [...this.users.values()].find((entry) => entry.email === ownerEmail);
    const member = [...this.users.values()].find((entry) => entry.email === memberEmail);
    if (!owner || !member) throw new Error('Both share users must be seeded first');
    const list = this.lists.find((entry) => entry.id === listId && entry.user_id === owner.id);
    if (!list) throw new Error(`List ${listId} is not owned by ${ownerEmail}`);
    const existing = this.shares.find(
      (entry) => entry.list_id === listId && entry.user_id === member.id,
    );
    if (existing) return existing;
    const row: ShareRow = {
      list_id: listId,
      user_id: member.id,
      email: member.email,
      created_at: this.nextTimestamp(),
    };
    this.shares.push(row);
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

  /** Queues an error returned as `{ error }` from the next named RPC. */
  queueRpcError(name: string, error: unknown) {
    const queue = this.rpcFailures.get(name) ?? [];
    queue.push(error);
    this.rpcFailures.set(name, queue);
  }

  /** Queues a rejected promise from the next named RPC. */
  queueRpcThrow(name: string, error: Error) {
    const queue = this.rpcFailures.get(name) ?? [];
    queue.push({ __throw: error });
    this.rpcFailures.set(name, queue);
  }

  lastAuthCall(method: string): unknown[] | null {
    for (let index = this.authCalls.length - 1; index >= 0; index -= 1) {
      const call = this.authCalls[index];
      if (call.method === method) return call.args;
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private logAuth(method: string, args: unknown[]) {
    this.authCalls.push({ method, args });
  }

  private createUser(email: string, password: string, confirmed: boolean): FakeUser {
    this.seededUsers += 1;
    const user: FakeUser = {
      id: `user-${this.seededUsers}`,
      email,
      password,
      confirmed,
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

  private nextPosition(listId: string): number {
    const max = this.items
      .filter((item) => item.list_id === listId)
      .reduce((highest, item) => Math.max(highest, item.position), 0);
    return max + 1000;
  }

  private isListOwner(userId: string | null, listId: string): boolean {
    if (!userId) return false;
    return this.lists.some((row) => row.id === listId && row.user_id === userId);
  }

  private isSharedWith(userId: string | null, listId: string): boolean {
    if (!userId) return false;
    return this.shares.some((row) => row.list_id === listId && row.user_id === userId);
  }

  private canAccessList(userId: string | null, listId: string): boolean {
    return this.isListOwner(userId, listId) || this.isSharedWith(userId, listId);
  }

  private takeDataFailure(action: DataAction) {
    const failure = this.dataFailures[action].shift();
    if (failure && typeof failure === 'object' && '__throw' in failure) {
      throw (failure as { __throw: Error }).__throw;
    }
    return failure;
  }

  private takeRpcFailure(name: string) {
    const queue = this.rpcFailures.get(name);
    if (!queue || queue.length === 0) return undefined;
    const failure = queue.shift();
    if (failure && typeof failure === 'object' && '__throw' in failure) {
      throw (failure as { __throw: Error }).__throw;
    }
    return failure;
  }

  private shareList(caller: string | null, args: Record<string, unknown>): string {
    if (!caller) return 'not_authenticated';
    const listId = String(args.target_list_id ?? '');
    if (!this.isListOwner(caller, listId)) return 'not_owner';

    const email = String(args.invitee_email ?? '').trim().toLowerCase();
    if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return 'invalid_email';
    }

    const invitee = [...this.users.values()].find((entry) => entry.email === email);
    if (!invitee) return 'not_found';
    if (invitee.id === caller) return 'self';
    if (this.isSharedWith(invitee.id, listId)) return 'already_shared';

    this.shares.push({
      list_id: listId,
      user_id: invitee.id,
      email,
      created_at: this.nextTimestamp(),
    });
    return 'shared';
  }

  private unshareList(caller: string | null, args: Record<string, unknown>): boolean {
    if (!caller) return false;
    const listId = String(args.target_list_id ?? '');
    if (!this.isListOwner(caller, listId)) return false;
    const memberId = String(args.member_user_id ?? '');
    const before = this.shares.length;
    this.shares = this.shares.filter(
      (row) => !(row.list_id === listId && row.user_id === memberId),
    );
    return this.shares.length < before;
  }

  private reorderItems(caller: string | null, args: Record<string, unknown>): boolean {
    if (!caller) return false;
    const listId = String(args.target_list_id ?? '');
    if (!this.canAccessList(caller, listId)) return false;

    const rawIds = args.item_ids;
    if (!Array.isArray(rawIds)) return false;
    if (rawIds.some((id) => typeof id !== 'string' || !id)) return false;
    const ids = rawIds as string[];

    const listItems = this.items.filter((item) => item.list_id === listId);
    if (ids.length !== listItems.length) return false;
    if (new Set(ids).size !== listItems.length) return false;
    const itemIds = new Set(listItems.map((item) => item.id));
    if (!ids.every((id) => itemIds.has(id))) return false;

    ids.forEach((id, index) => {
      const row = this.items.find((item) => item.id === id && item.list_id === listId);
      if (row) row.position = (index + 1) * 1000;
    });
    return true;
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
        error: permissionDenied(query.table),
      };
    }

    if (query.table === 'lists') {
      return this.executeLists(query, userId);
    }
    if (query.table === 'items') {
      return this.executeItems(query, userId, rawPayload);
    }
    if (query.table === 'list_shares') {
      return this.executeShares(query, userId);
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
        (row) => this.canAccessList(userId, row.id) && matchesFilters(row, query.filters),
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
      const includeShares = query.columns.includes('list_shares');
      const data = rows.map((row) => ({
        id: row.id,
        name: row.name,
        created_at: row.created_at,
        user_id: row.user_id,
        ...(includeItems
          ? {
              items: this.items
                .filter((item) => item.list_id === row.id)
                .sort(
                  (a, b) =>
                    a.position - b.position ||
                    Date.parse(a.created_at) - Date.parse(b.created_at) ||
                    a.id.localeCompare(b.id),
                )
                .map((item) => this.publicItem(item)),
            }
          : {}),
        ...(includeShares
          ? {
              list_shares: this.shares
                .filter(
                  (share) =>
                    share.list_id === row.id &&
                    (row.user_id === userId || share.user_id === userId),
                )
                .map((share) => this.publicShare(share)),
            }
          : {}),
      }));
      return this.finish(data, query.mode, query.action, query.returning);
    }

    if (query.action === 'insert') {
      const extra = extraColumns(query.payload, LIST_INSERT_COLUMNS);
      if (extra.length > 0) {
        return { data: null, error: permissionDenied('lists') };
      }
      const row: ListRow = {
        id: `list-${++this.counter}`,
        user_id: userId,
        name: String(query.payload?.name ?? ''),
        created_at: this.nextTimestamp(),
      };
      this.lists.push(row);
      return this.finish(
        [{ id: row.id, name: row.name, created_at: row.created_at, user_id: row.user_id }],
        query.mode,
        query.action,
        query.returning,
      );
    }

    if (query.action === 'update') {
      const extra = extraColumns(query.payload, LIST_UPDATE_COLUMNS);
      if (extra.length > 0) {
        return { data: null, error: permissionDenied('lists') };
      }
      // RLS restricts updates to the owner; filters such as user_id are applied on top.
      const rows = this.lists.filter(
        (row) =>
          row.user_id === userId &&
          matchesFilters(row, query.filters),
      );
      for (const row of rows) {
        if (typeof query.payload?.name === 'string') row.name = query.payload.name;
      }
      return this.finish(
        rows.map((row) => ({
          id: row.id,
          name: row.name,
          created_at: row.created_at,
          user_id: row.user_id,
        })),
        query.mode,
        query.action,
        query.returning,
      );
    }

    // Delete: owners only, cascading to items and shares.
    const rows = this.lists.filter(
      (row) => row.user_id === userId && matchesFilters(row, query.filters),
    );
    const removedIds = new Set(rows.map((row) => row.id));
    this.lists = this.lists.filter((row) => !removedIds.has(row.id));
    this.items = this.items.filter((item) => !removedIds.has(item.list_id));
    this.shares = this.shares.filter((share) => !removedIds.has(share.list_id));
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
      let rows = this.items.filter(
        (row) =>
          this.canAccessList(userId, row.list_id) && matchesFilters(row, query.filters),
      );
      if (query.order) {
        const direction = query.order.ascending ? 1 : -1;
        rows = [...rows].sort((a, b) => direction * (a.position - b.position));
      }
      const data = rows.map((item) => this.publicItem(item));
      return this.finish(data, query.mode, query.action, query.returning);
    }

    if (query.action === 'insert') {
      const extra = extraColumns(rawPayload, ITEM_INSERT_COLUMNS);
      if (extra.length > 0) {
        return { data: null, error: permissionDenied('items') };
      }
      const listId = String(rawPayload?.list_id ?? '');
      if (!this.canAccessList(userId, listId)) {
        return {
          data: null,
          error: {
            name: 'PostgrestError',
            message: 'new row violates row-level security policy for table "items"',
            code: '42501',
            status: 403,
          },
        };
      }
      const row: ItemRow = {
        id: `item-${++this.counter}`,
        user_id: userId,
        list_id: listId,
        text: String(rawPayload?.text ?? ''),
        done: false,
        due_date:
          typeof rawPayload?.due_date === 'string' && rawPayload.due_date
            ? rawPayload.due_date
            : null,
        position: this.nextPosition(listId),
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
      const extra = extraColumns(query.payload, ITEM_UPDATE_COLUMNS);
      if (extra.length > 0) {
        return { data: null, error: permissionDenied('items') };
      }
      const rows = this.items.filter(
        (row) =>
          this.canAccessList(userId, row.list_id) && matchesFilters(row, query.filters),
      );
      for (const row of rows) {
        if (typeof query.payload?.text === 'string') row.text = query.payload.text;
        if (typeof query.payload?.done === 'boolean') row.done = query.payload.done;
        if (query.payload && 'due_date' in query.payload) {
          const nextDue = query.payload.due_date;
          row.due_date = typeof nextDue === 'string' && nextDue ? nextDue : null;
        }
      }
      return this.finish(
        rows.map((row) => this.publicItem(row)),
        query.mode,
        query.action,
        query.returning,
      );
    }

    // Delete: owners and collaborators may delete items on accessible lists.
    const rows = this.items.filter(
      (row) =>
        this.canAccessList(userId, row.list_id) && matchesFilters(row, query.filters),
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

  private executeShares(
    query: {
      action: DataAction;
      columns: string;
      filters: Array<[string, unknown]>;
      mode: QueryMode;
      returning: boolean;
    },
    userId: string,
  ): QueryResult {
    if (query.action !== 'select') {
      return { data: null, error: permissionDenied('list_shares') };
    }
    const rows = this.shares.filter(
      (row) =>
        (row.user_id === userId || this.isListOwner(userId, row.list_id)) &&
        matchesFilters(row as unknown as Record<string, unknown>, query.filters),
    );
    return this.finish(
      rows.map((row) => this.publicShare(row)),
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
      due_date: row.due_date,
      position: row.position,
      created_at: row.created_at,
    };
  }

  private publicShare(row: ShareRow) {
    return {
      list_id: row.list_id,
      user_id: row.user_id,
      email: row.email,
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
