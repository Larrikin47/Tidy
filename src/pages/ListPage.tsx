import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLists } from '../context/ListsContext';
import { useToast } from '../context/ToastContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import type { Item, ListFilter } from '../types';
import { moveItemBy, moveItemTo, splitItems } from '../lib/lists';
import { dueDateError, itemTextError, listNameError } from '../lib/validation';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  ItemRow,
  type ItemReorderControls,
} from '../components/ItemRow';
import { ShareDialog } from '../components/ShareDialog';
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  CalendarIcon,
  CheckCircleIcon,
  ListIcon,
  PencilIcon,
  PlusIcon,
  ShareIcon,
  TrashIcon,
  UsersIcon,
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

type AddErrorField = 'text' | 'due';

export function ListPage() {
  const { listId = '' } = useParams<{ listId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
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
    clearCompleted,
    reorderItems,
    shareList,
    removeShare,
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
  const [addDueDate, setAddDueDate] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [addErrorField, setAddErrorField] = useState<AddErrorField>('text');
  const [adding, setAdding] = useState(false);
  const addInputRef = useRef<HTMLInputElement>(null);
  const addDueRef = useRef<HTMLInputElement>(null);
  // Set before `adding` flips back to false so the effect below can focus the
  // input only after it has been re-enabled (focusing a disabled input is a no-op).
  const refocusAddRef = useRef(false);

  // View state
  const [filter, setFilter] = useState<ListFilter>('all');

  // Per-item pending state for optimistic done/not-done toggles
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());

  // Reorder state (optimistic in context, with rollback on failure)
  const [reordering, setReordering] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const draggedIdRef = useRef<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [reorderAnnouncement, setReorderAnnouncement] = useState('');

  // Dialogs
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  // Reset transient UI whenever we switch lists.
  useEffect(() => {
    setIsRenaming(false);
    setRenameValue('');
    setRenameError(null);
    setRenaming(false);
    setAddText('');
    setAddDueDate('');
    setAddError(null);
    setAddErrorField('text');
    setAdding(false);
    refocusAddRef.current = false;
    setFilter('all');
    setTogglingIds(new Set());
    setReordering(false);
    draggedIdRef.current = null;
    setDraggedId(null);
    setDragOverId(null);
    setReorderAnnouncement('');
    setDeleteOpen(false);
    setDeleting(false);
    setClearOpen(false);
    setClearing(false);
    setShareOpen(false);
  }, [listId]);

  useEffect(() => {
    if (!renaming && renameError && isRenaming) renameInputRef.current?.focus();
  }, [isRenaming, renaming, renameError]);

  useEffect(() => {
    if (adding) return;
    if (addError) {
      if (addErrorField === 'due') addDueRef.current?.focus();
      else addInputRef.current?.focus();
    } else if (refocusAddRef.current) {
      refocusAddRef.current = false;
      addInputRef.current?.focus();
    }
  }, [adding, addError, addErrorField]);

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
  const isOwner = Boolean(user && list.user_id === user.id);
  const { open, done } = splitItems(list.items);
  const openIds = open.map((item) => item.id);
  const itemWord = list.items.length === 1 ? 'item' : 'items';

  function startRenaming() {
    if (!list || !isOwner) return;
    setRenameValue(list.name);
    setRenameError(null);
    setIsRenaming(true);
  }

  async function handleRenameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!list || renaming || !isOwner) return;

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

    const textValidation = itemTextError(addText);
    if (textValidation) {
      setAddError(textValidation);
      setAddErrorField('text');
      addInputRef.current?.focus();
      return;
    }

    const dueValidation = dueDateError(addDueDate);
    if (dueValidation) {
      setAddError(dueValidation);
      setAddErrorField('due');
      addDueRef.current?.focus();
      return;
    }

    setAdding(true);
    const error = await addItem(list.id, addText, addDueDate || null);
    setAdding(false);
    if (error) {
      setAddErrorField('text');
      setAddError(error);
      return;
    }
    setAddText('');
    setAddDueDate('');
    setAddError(null);
    if (filter === 'done') setFilter('all');
    refocusAddRef.current = true;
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

  async function handleConfirmClear() {
    if (!list || clearing) return;
    const count = done.length;
    setClearing(true);
    const error = await clearCompleted(list.id);
    setClearing(false);
    setClearOpen(false);
    if (error) {
      showToast(error, 'error');
      return;
    }
    if (filter === 'done') setFilter('all');
    if (count > 0) {
      showToast(
        `Cleared ${count} completed ${count === 1 ? 'item' : 'items'}.`,
        'success',
      );
    }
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

  function changeFilter(next: ListFilter) {
    setFilter(next);
    draggedIdRef.current = null;
    setDraggedId(null);
    setDragOverId(null);
  }

  async function commitOpenOrder(nextOpenIds: string[], movedId: string) {
    if (!list || reordering) return;
    const moved = list.items.find((item) => item.id === movedId);
    draggedIdRef.current = null;
    setDraggedId(null);
    setDragOverId(null);
    setReordering(true);
    const error = await reorderItems(list.id, nextOpenIds);
    setReordering(false);
    if (error) {
      showToast(error, 'error');
      return;
    }
    const position = nextOpenIds.indexOf(movedId) + 1;
    if (moved && position > 0) {
      setReorderAnnouncement(
        `${moved.text} moved to position ${position} of ${nextOpenIds.length}.`,
      );
    }
  }

  function handleMove(itemId: string, offset: number) {
    if (reordering) return;
    const next = moveItemBy(openIds, itemId, offset);
    if (next.every((id, index) => id === openIds[index])) return;
    void commitOpenOrder(next, itemId);
  }

  function handleDropOn(targetId: string) {
    const sourceId = draggedIdRef.current;
    if (!sourceId || sourceId === targetId) {
      draggedIdRef.current = null;
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const next = moveItemTo(openIds, sourceId, targetId);
    if (next.every((id, index) => id === openIds[index])) {
      draggedIdRef.current = null;
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    void commitOpenOrder(next, sourceId);
  }

  function buildReorderControls(item: Item, index: number): ItemReorderControls {
    const dragEnabled = !reordering && open.length > 1;
    return {
      canMoveUp: index > 0,
      canMoveDown: index < open.length - 1,
      disabled: reordering,
      dragging: draggedId === item.id,
      dropTarget: dragOverId === item.id && draggedId !== item.id,
      onMoveUp: () => handleMove(item.id, -1),
      onMoveDown: () => handleMove(item.id, 1),
      onDragStart: () => {
        draggedIdRef.current = item.id;
        setDraggedId(item.id);
        setDragOverId(null);
      },
      onDragEnd: () => {
        draggedIdRef.current = null;
        setDraggedId(null);
        setDragOverId(null);
      },
      onDragOver: (event: DragEvent<HTMLLIElement>) => {
        const sourceId = draggedIdRef.current;
        if (!dragEnabled || !sourceId || sourceId === item.id) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (dragOverId !== item.id) setDragOverId(item.id);
      },
      onDrop: (event: DragEvent<HTMLLIElement>) => {
        const sourceId = draggedIdRef.current;
        if (!dragEnabled || !sourceId || sourceId === item.id) return;
        event.preventDefault();
        handleDropOn(item.id);
      },
    };
  }

  function renderItem(item: Item, reorder?: ItemReorderControls) {
    return (
      <ItemRow
        key={item.id}
        item={item}
        toggling={togglingIds.has(item.id)}
        onToggle={(nextDone) => void handleToggle(item.id, nextDone)}
        onEdit={(text, dueDate) => editItem(activeListId, item.id, text, dueDate)}
        onDelete={() => deleteItem(activeListId, item.id)}
        reorder={reorder}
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
              <p className="eyebrow">{isOwner ? 'List' : 'Shared list'}</p>
              <h1 className="list-title">{list.name}</h1>
              <p className="list-meta">
                {!isOwner ? (
                  <span className="shared-badge">
                    <UsersIcon size={14} />
                    Shared with you
                  </span>
                ) : null}
                {isOwner && list.shares.length > 0 ? (
                  <span className="shared-badge shared-badge-owner">
                    <UsersIcon size={14} />
                    Shared with {list.shares.length}{' '}
                    {list.shares.length === 1 ? 'person' : 'people'}
                  </span>
                ) : null}
                <span>{open.length} open</span>
                <span className="meta-dot" aria-hidden="true">
                  ·
                </span>
                <span>{done.length} done</span>
              </p>
              {!isOwner ? (
                <p className="list-note">
                  You can add, tick, edit, reorder and delete items. Only the
                  owner can rename, delete or share this list.
                </p>
              ) : null}
            </>
          )}
        </div>

        {!isRenaming && isOwner ? (
          <div className="list-actions">
            <button
              type="button"
              className="btn btn-outlined btn-sm share-trigger"
              onClick={() => setShareOpen(true)}
              aria-label="Share list"
              title="Share list"
            >
              <ShareIcon size={16} />
              Share
              {list.shares.length > 0 ? (
                <span className="share-count-badge" aria-hidden="true">
                  {list.shares.length}
                </span>
              ) : null}
            </button>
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
            aria-invalid={addError && addErrorField === 'text' ? true : undefined}
            aria-describedby={addError ? 'add-item-error' : undefined}
            className={addError && addErrorField === 'text' ? 'has-error' : undefined}
          />
          <div className="due-input-wrap add-due-wrap">
            <CalendarIcon size={17} />
            <label htmlFor="new-item-due" className="sr-only">
              Due date (optional)
            </label>
            <input
              ref={addDueRef}
              id="new-item-due"
              name="dueDate"
              type="date"
              value={addDueDate}
              onChange={(event) => {
                setAddDueDate(event.target.value);
                if (addError) setAddError(null);
              }}
              disabled={adding}
              title="Due date (optional)"
              aria-invalid={addError && addErrorField === 'due' ? true : undefined}
              aria-describedby={addError ? 'add-item-error' : undefined}
              className={addError && addErrorField === 'due' ? 'has-error' : undefined}
            />
          </div>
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
          <div className="list-toolbar">
            <div className="filter-group" role="group" aria-label="Filter items">
              <button
                type="button"
                className={`filter-btn${filter === 'all' ? ' is-active' : ''}`}
                aria-pressed={filter === 'all'}
                onClick={() => changeFilter('all')}
              >
                All
                <span className="filter-count">{list.items.length}</span>
              </button>
              <button
                type="button"
                className={`filter-btn${filter === 'open' ? ' is-active' : ''}`}
                aria-pressed={filter === 'open'}
                onClick={() => changeFilter('open')}
              >
                To do
                <span className="filter-count">{open.length}</span>
              </button>
              <button
                type="button"
                className={`filter-btn${filter === 'done' ? ' is-active' : ''}`}
                aria-pressed={filter === 'done'}
                onClick={() => changeFilter('done')}
              >
                Done
                <span className="filter-count">{done.length}</span>
              </button>
            </div>
            {done.length > 0 ? (
              <button
                type="button"
                className="btn btn-ghost btn-danger-ghost btn-sm clear-completed-btn"
                onClick={() => setClearOpen(true)}
              >
                <TrashIcon size={15} />
                Clear completed
              </button>
            ) : null}
          </div>

          <p className="sr-only" role="status" aria-live="polite">
            {reorderAnnouncement}
          </p>

          {filter !== 'done' ? (
            open.length > 0 ? (
              <section className="items-section" aria-labelledby="open-heading">
                <div className="section-head">
                  <h2 id="open-heading" className="section-title">
                    To do
                  </h2>
                  <span className="section-count">{open.length}</span>
                </div>
                <ul className="items-card">
                  {open.map((item, index) =>
                    renderItem(
                      item,
                      open.length > 1 ? buildReorderControls(item, index) : undefined,
                    ),
                  )}
                </ul>
              </section>
            ) : (
              <div className="all-done-banner" role="status">
                <CheckCircleIcon size={20} />
                <span>All done here. Nicely cleared.</span>
              </div>
            )
          ) : null}

          {filter !== 'open' && done.length > 0 ? (
            <section className="items-section done-section" aria-labelledby="done-heading">
              <div className="section-head">
                <h2 id="done-heading" className="section-title">
                  Done
                </h2>
                <span className="section-count section-count-quiet">{done.length}</span>
              </div>
              <ul className="items-card items-card-done">
                {done.map((item) => renderItem(item))}
              </ul>
            </section>
          ) : null}

          {filter === 'done' && done.length === 0 ? (
            <div className="filter-empty" role="status">
              <span className="filter-empty-icon" aria-hidden="true">
                <CheckCircleIcon size={22} />
              </span>
              <h2>Nothing done yet</h2>
              <p>Tick something off and it’ll move here.</p>
              <button
                type="button"
                className="btn btn-outlined btn-sm"
                onClick={() => changeFilter('all')}
              >
                Show all items
              </button>
            </div>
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

      <ConfirmDialog
        open={clearOpen}
        title="Clear completed items?"
        description={
          <>
            This will permanently delete{' '}
            <strong>
              {done.length} completed {done.length === 1 ? 'item' : 'items'}
            </strong>{' '}
            from “{list.name}”. This can’t be undone.
          </>
        }
        confirmLabel="Clear completed"
        busyLabel="Clearing…"
        busy={clearing}
        onConfirm={() => void handleConfirmClear()}
        onCancel={() => {
          if (!clearing) setClearOpen(false);
        }}
      />

      {isOwner ? (
        <ShareDialog
          open={shareOpen}
          listName={list.name}
          shares={list.shares}
          onShare={(email) => shareList(list.id, email)}
          onRemove={(memberUserId) => removeShare(list.id, memberUserId)}
          onClose={() => setShareOpen(false)}
        />
      ) : null}
    </div>
  );
}
