import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLists } from '../context/ListsContext';
import { useToast } from '../context/ToastContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import type { Item } from '../types';
import { splitItems } from '../lib/lists';
import { itemTextError, listNameError } from '../lib/validation';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ItemRow } from '../components/ItemRow';
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  ListIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from '../components/Icons';

function BackToLists() {
  return (
    <Link to="/" className="back-link">
      <ArrowLeftIcon size={18} />
      All lists
    </Link>
  );
}

function DetailSkeleton() {
  return (
    <div className="detail-inner list-page">
      <BackToLists />
      <p className="sr-only" role="status">
        Loading your list…
      </p>
      <div className="detail-skeleton" aria-hidden="true">
        <span className="skeleton-line skeleton-line-sm" />
        <span className="skeleton-line skeleton-line-lg" />
        <span className="skeleton-line skeleton-line-md" />
        <span className="skeleton-block" />
        <span className="skeleton-block skeleton-block-short" />
      </div>
    </div>
  );
}

export function ListPage() {
  const { listId = '' } = useParams<{ listId: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    lists,
    loading,
    loadError,
    retryLoad,
    renameList,
    deleteList,
    addItem,
    setItemDone,
    editItem,
    deleteItem,
  } = useLists();

  const list = lists.find((entry) => entry.id === listId);
  useDocumentTitle(list ? `${list.name} · Tidy` : 'List · Tidy');

  // Rename state
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);

  // Add-item state
  const [addText, setAddText] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const addInputRef = useRef<HTMLInputElement>(null);
  // Set before `adding` flips back to false so the effect below can focus the
  // input only after it has been re-enabled (focusing a disabled input is a no-op).
  const refocusAddRef = useRef(false);

  // Per-item pending state for optimistic done/not-done toggles
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());

  // Delete-list confirmation state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Reset transient UI whenever we switch lists.
  useEffect(() => {
    setIsRenaming(false);
    setRenameValue('');
    setRenameError(null);
    setRenaming(false);
    setAddText('');
    setAddError(null);
    setAdding(false);
    refocusAddRef.current = false;
    setTogglingIds(new Set());
    setDeleteOpen(false);
    setDeleting(false);
  }, [listId]);

  useEffect(() => {
    if (!renaming && renameError && isRenaming) renameInputRef.current?.focus();
  }, [isRenaming, renaming, renameError]);

  useEffect(() => {
    if (adding) return;
    if (addError) {
      addInputRef.current?.focus();
    } else if (refocusAddRef.current) {
      refocusAddRef.current = false;
      addInputRef.current?.focus();
    }
  }, [adding, addError]);

  useEffect(() => {
    if (isRenaming) {
      const input = renameInputRef.current;
      if (!input) return;
      input.focus();
      input.select();
    }
  }, [isRenaming]);

  if (loading && !list) {
    return <DetailSkeleton />;
  }

  if (loadError && lists.length === 0) {
    return (
      <div className="detail-inner list-page">
        <BackToLists />
        <div className="state-card" role="alert">
          <span className="state-icon state-icon-error" aria-hidden="true">
            <AlertCircleIcon size={28} />
          </span>
          <p className="eyebrow">Connection trouble</p>
          <h1>We couldn’t load your lists.</h1>
          <p>{loadError}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void retryLoad()}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!list) {
    return (
      <div className="detail-inner list-page">
        <BackToLists />
        <div className="state-card">
          <span className="state-icon" aria-hidden="true">
            <ListIcon size={28} />
          </span>
          <p className="eyebrow">Nothing here</p>
          <h1>We couldn’t find that list.</h1>
          <p>It may have been deleted, or it belongs to someone else.</p>
          <Link to="/" className="btn btn-primary">
            Back to your lists
          </Link>
        </div>
      </div>
    );
  }

  const activeListId = list.id;
  const { open, done } = splitItems(list.items);
  const itemWord = list.items.length === 1 ? 'item' : 'items';

  function startRenaming() {
    if (!list) return;
    setRenameValue(list.name);
    setRenameError(null);
    setIsRenaming(true);
  }

  async function handleRenameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!list || renaming) return;

    const validation = listNameError(renameValue);
    if (validation) {
      setRenameError(validation);
      renameInputRef.current?.focus();
      return;
    }

    setRenaming(true);
    const error = await renameList(list.id, renameValue);
    setRenaming(false);
    if (error) {
      setRenameError(error);
      renameInputRef.current?.focus();
      return;
    }
    setIsRenaming(false);
  }

  async function handleAddSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!list || adding) return;

    const validation = itemTextError(addText);
    if (validation) {
      setAddError(validation);
      addInputRef.current?.focus();
      return;
    }

    setAdding(true);
    const error = await addItem(list.id, addText);
    setAdding(false);
    if (error) {
      setAddError(error);
      return;
    }
    setAddText('');
    setAddError(null);
    refocusAddRef.current = true;
  }

  async function handleToggle(itemId: string, nextDone: boolean) {
    setTogglingIds((current) => new Set(current).add(itemId));
    const error = await setItemDone(listId, itemId, nextDone);
    setTogglingIds((current) => {
      const next = new Set(current);
      next.delete(itemId);
      return next;
    });
    if (error) showToast(error, 'error');
  }

  async function handleConfirmDelete() {
    if (!list || deleting) return;
    setDeleting(true);
    const error = await deleteList(list.id);
    setDeleting(false);
    setDeleteOpen(false);
    if (error) {
      showToast(error, 'error');
      return;
    }
    navigate('/', { replace: true });
  }

  function renderItem(item: Item) {
    return (
      <ItemRow
        key={item.id}
        item={item}
        toggling={togglingIds.has(item.id)}
        onToggle={(nextDone) => void handleToggle(item.id, nextDone)}
        onEdit={(text) => editItem(activeListId, item.id, text)}
        onDelete={() => deleteItem(activeListId, item.id)}
      />
    );
  }

  return (
    <div className="detail-inner list-page">
      <BackToLists />

      <header className="list-header">
        <div className="list-heading">
          {isRenaming ? (
            <form className="rename-form" onSubmit={handleRenameSubmit} noValidate>
              <label htmlFor="rename-list" className="sr-only">
                List name
              </label>
              <div className="rename-row">
                <input
                  ref={renameInputRef}
                  id="rename-list"
                  name="listName"
                  type="text"
                  value={renameValue}
                  onChange={(event) => {
                    setRenameValue(event.target.value);
                    if (renameError) setRenameError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && !renaming) {
                      event.preventDefault();
                      setIsRenaming(false);
                      setRenameError(null);
                    }
                  }}
                  autoComplete="off"
                  disabled={renaming}
                  aria-invalid={renameError ? true : undefined}
                  aria-describedby={renameError ? 'rename-error' : undefined}
                  className={renameError ? 'has-error' : undefined}
                />
                <button type="submit" className="btn btn-primary" disabled={renaming}>
                  {renaming ? 'Saving…' : 'Save name'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    if (renaming) return;
                    setIsRenaming(false);
                    setRenameError(null);
                  }}
                  disabled={renaming}
                >
                  Cancel
                </button>
              </div>
              {renameError ? (
                <p id="rename-error" className="field-error" role="alert">
                  {renameError}
                </p>
              ) : null}
            </form>
          ) : (
            <>
              <p className="eyebrow">List</p>
              <h1 className="list-title">{list.name}</h1>
              <p className="list-meta">
                <span>{open.length} open</span>
                <span className="meta-dot" aria-hidden="true">
                  ·
                </span>
                <span>{done.length} done</span>
              </p>
            </>
          )}
        </div>

        {!isRenaming ? (
          <div className="list-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={startRenaming}
            >
              <PencilIcon size={16} />
              Rename
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-danger-ghost btn-sm"
              onClick={() => setDeleteOpen(true)}
            >
              <TrashIcon size={16} />
              Delete
            </button>
          </div>
        ) : null}
      </header>

      <section className="add-item-section" aria-label="Add an item">
        <form className="add-item-form" onSubmit={handleAddSubmit} noValidate>
          <label htmlFor="new-item-text" className="sr-only">
            Add an item
          </label>
          <input
            ref={addInputRef}
            id="new-item-text"
            name="itemText"
            type="text"
            placeholder="Add an item…"
            value={addText}
            onChange={(event) => {
              setAddText(event.target.value);
              if (addError) setAddError(null);
            }}
            autoComplete="off"
            enterKeyHint="done"
            disabled={adding}
            required
            aria-invalid={addError ? true : undefined}
            aria-describedby={addError ? 'add-item-error' : undefined}
            className={addError ? 'has-error' : undefined}
          />
          <button type="submit" className="btn btn-primary btn-add" disabled={adding}>
            {adding ? (
              <>
                <span className="btn-spinner" aria-hidden="true" />
                Adding…
              </>
            ) : (
              <>
                <PlusIcon size={18} />
                Add item
              </>
            )}
          </button>
        </form>
        {addError ? (
          <p id="add-item-error" className="field-error add-item-error" role="alert">
            {addError}
          </p>
        ) : null}
      </section>

      {list.items.length === 0 ? (
        <div className="empty-items">
          <span className="empty-items-icon" aria-hidden="true">
            <ListIcon size={26} />
          </span>
          <h2>Nothing on this list yet</h2>
          <p>Add your first item above and it’ll show up right here.</p>
        </div>
      ) : (
        <>
          {open.length > 0 ? (
            <section className="items-section" aria-labelledby="open-heading">
              <div className="section-head">
                <h2 id="open-heading" className="section-title">
                  To do
                </h2>
                <span className="section-count">{open.length}</span>
              </div>
              <ul className="items-card">{open.map((item) => renderItem(item))}</ul>
            </section>
          ) : (
            <div className="all-done-banner" role="status">
              <CheckCircleIcon size={20} />
              <span>All done here. Nicely cleared.</span>
            </div>
          )}

          {done.length > 0 ? (
            <section className="items-section done-section" aria-labelledby="done-heading">
              <div className="section-head">
                <h2 id="done-heading" className="section-title">
                  Done
                </h2>
                <span className="section-count section-count-quiet">{done.length}</span>
              </div>
              <ul className="items-card items-card-done">{done.map((item) => renderItem(item))}</ul>
            </section>
          ) : null}
        </>
      )}

      <ConfirmDialog
        open={deleteOpen}
        title="Delete this list?"
        description={
          <>
            This will permanently delete <strong>“{list.name}”</strong> and its{' '}
            {list.items.length} {itemWord}. This can’t be undone.
          </>
        }
        confirmLabel="Delete list"
        busyLabel="Deleting…"
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deleting) setDeleteOpen(false);
        }}
      />
    </div>
  );
}
