import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLists } from '../context/ListsContext';
import { useToast } from '../context/ToastContext';
import { Brand } from './Brand';
import { ThemeToggle } from './ThemeToggle';
import {
  AlertCircleIcon,
  ListIcon,
  LockIcon,
  LogOutIcon,
  PlusIcon,
  RefreshIcon,
  UsersIcon,
} from './Icons';
import { countOpen, formatOpenCount } from '../lib/lists';
import { listNameError } from '../lib/validation';

function NewListForm() {
  const { createList } = useLists();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // The input is disabled while the request is in flight, so move focus back
  // once it is re-enabled and there is an error to correct.
  useEffect(() => {
    if (!pending && error) inputRef.current?.focus();
  }, [pending, error]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const validation = listNameError(name);
    if (validation) {
      setError(validation);
      inputRef.current?.focus();
      return;
    }

    setPending(true);
    setError(null);
    try {
      const result = await createList(name);
      if (result.error || !result.list) {
        setError(result.error ?? 'We couldn’t create that list. Please try again.');
        inputRef.current?.focus();
        return;
      }
      setName('');
      navigate(`/lists/${result.list.id}`);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="new-list-form" onSubmit={handleSubmit} noValidate>
      <label htmlFor="new-list-name" className="eyebrow">
        New list
      </label>
      <div className="new-list-row">
        <input
          ref={inputRef}
          id="new-list-name"
          name="listName"
          type="text"
          placeholder="Groceries, weekend…"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (error) setError(null);
          }}
          autoComplete="off"
          enterKeyHint="done"
          disabled={pending}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'new-list-error' : undefined}
          className={error ? 'has-error' : undefined}
        />
        <button
          type="submit"
          className="btn btn-accent btn-square"
          disabled={pending}
          aria-label="Create list"
          title="Create list"
        >
          {pending ? <span className="btn-spinner" aria-hidden="true" /> : <PlusIcon size={21} />}
        </button>
      </div>
      {error ? (
        <p id="new-list-error" className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function ListSkeleton() {
  return (
    <div>
      <p className="sr-only" role="status">
        Loading your lists…
      </p>
      <div className="list-skeleton" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

export function Sidebar() {
  const { lists, loading, loadError, retryLoad, refresh, refreshing } = useLists();
  const { user, signOut } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    await signOut();
    navigate('/login', { replace: true });
  }

  async function handleRefresh() {
    if (refreshing || loading) return;
    const error = await refresh();
    if (error) showToast(error, 'error');
  }

  return (
    <aside className="sidebar" aria-label="Your lists and account">
      <div className="sidebar-top">
        <div className="sidebar-brand-row">
          <Link to="/" className="brand-link" aria-label="Tidy home">
            <Brand />
          </Link>
          <button
            type="button"
            className="btn btn-ghost btn-sm logout-btn"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            <LogOutIcon size={17} />
            <span>{signingOut ? 'Logging out…' : 'Log out'}</span>
          </button>
        </div>
        {user?.email ? (
          <p className="account-email" title={user.email}>
            Signed in as <span>{user.email}</span>
          </p>
        ) : null}
      </div>

      <NewListForm />

      <div className="lists-header">
        <h2>Your lists</h2>
        <button
          type="button"
          className="icon-btn refresh-btn"
          onClick={handleRefresh}
          disabled={refreshing || loading}
          aria-label="Refresh lists"
          title="Refresh lists"
        >
          <RefreshIcon size={17} className={refreshing ? 'spin' : undefined} />
        </button>
      </div>

      <div className="lists-scroll">
        {loading ? (
          <ListSkeleton />
        ) : loadError ? (
          <div className="sidebar-state" role="alert">
            <span className="sidebar-state-icon" aria-hidden="true">
              <AlertCircleIcon size={22} />
            </span>
            <p className="sidebar-state-title">Couldn’t load your lists</p>
            <p className="sidebar-state-text">{loadError}</p>
            <button
              type="button"
              className="btn btn-outlined btn-sm"
              onClick={() => void retryLoad()}
            >
              Try again
            </button>
          </div>
        ) : lists.length === 0 ? (
          <div className="sidebar-empty">
            <span className="sidebar-empty-icon" aria-hidden="true">
              <ListIcon size={24} />
            </span>
            <p className="sidebar-state-title">No lists yet</p>
            <p className="sidebar-state-text">
              Create your first list above — groceries, a trip, a busy week.
            </p>
          </div>
        ) : (
          <nav aria-label="Your lists">
            <ul className="list-nav">
              {lists.map((list) => {
                const open = countOpen(list.items);
                const sharedWithMe = Boolean(user && list.user_id !== user.id);
                return (
                  <li key={list.id}>
                    <NavLink
                      to={`/lists/${list.id}`}
                      title={list.name}
                      className={({ isActive }) =>
                        `list-link${isActive ? ' is-active' : ''}`
                      }
                    >
                      <span className="list-link-main">
                        <span className="list-link-name">{list.name}</span>
                        {sharedWithMe ? (
                          <span className="list-shared-tag">
                            <UsersIcon size={12} />
                            Shared with you
                          </span>
                        ) : null}
                      </span>
                      <span
                        className="list-count"
                        aria-label={`${open} open ${open === 1 ? 'item' : 'items'}`}
                      >
                        {formatOpenCount(open)}
                      </span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
      </div>

      <div className="sidebar-foot">
        <LockIcon size={14} />
        <span className="sidebar-foot-text">Private by default</span>
        <ThemeToggle className="sidebar-theme-toggle" />
      </div>
    </aside>
  );
}
