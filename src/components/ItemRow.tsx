import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Item } from '../types';
import { useToast } from '../context/ToastContext';
import { itemTextError } from '../lib/validation';
import { PencilIcon, TrashIcon } from './Icons';

type ItemRowProps = {
  item: Item;
  toggling: boolean;
  onToggle: (nextDone: boolean) => void;
  onEdit: (text: string) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
};

export function ItemRow({ item, toggling, onToggle, onEdit, onDelete }: ItemRowProps) {
  const { showToast } = useToast();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) return;
    const input = editInputRef.current;
    if (!input) return;
    input.focus();
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }, [editing]);

  // The field is disabled while saving; once it is usable again, put focus
  // back so the error can be corrected without reaching for the mouse.
  useEffect(() => {
    if (editing && !saving && editError) editInputRef.current?.focus();
  }, [editing, saving, editError]);

  function startEditing() {
    setDraft(item.text);
    setEditError(null);
    setEditing(true);
  }

  function cancelEditing() {
    if (saving) return;
    setEditing(false);
    setDraft(item.text);
    setEditError(null);
  }

  async function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const validation = itemTextError(draft);
    if (validation) {
      setEditError(validation);
      editInputRef.current?.focus();
      return;
    }

    const trimmed = draft.trim();
    if (trimmed === item.text) {
      setEditing(false);
      setEditError(null);
      return;
    }

    setSaving(true);
    const error = await onEdit(trimmed);
    setSaving(false);
    if (error) {
      setEditError(error);
      editInputRef.current?.focus();
      return;
    }
    setEditing(false);
  }

  function handleEditKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && !saving) {
      event.preventDefault();
      cancelEditing();
    }
  }

  async function handleDelete() {
    if (deleting || toggling || saving) return;
    setDeleting(true);
    const error = await onDelete();
    if (error) {
      setDeleting(false);
      showToast(error, 'error');
    }
  }

  const controlsDisabled = toggling || deleting || saving;

  return (
    <li className={`item-row${item.done ? ' is-done' : ''}`} data-done={item.done}>
      {editing ? (
        <form className="item-edit-form" onSubmit={handleEditSubmit} noValidate>
          <label htmlFor={`edit-item-${item.id}`} className="sr-only">
            Edit item text
          </label>
          <input
            ref={editInputRef}
            id={`edit-item-${item.id}`}
            name="itemText"
            type="text"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              if (editError) setEditError(null);
            }}
            onKeyDown={handleEditKeyDown}
            autoComplete="off"
            disabled={saving}
            aria-invalid={editError ? true : undefined}
            aria-describedby={editError ? `edit-item-error-${item.id}` : undefined}
            className={editError ? 'has-error' : undefined}
          />
          <div className="item-edit-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={cancelEditing}
              disabled={saving}
            >
              Cancel
            </button>
          </div>
          {editError ? (
            <p id={`edit-item-error-${item.id}`} className="field-error item-edit-error" role="alert">
              {editError}
            </p>
          ) : null}
        </form>
      ) : (
        <>
          <input
            type="checkbox"
            className="item-check"
            checked={item.done}
            disabled={controlsDisabled || editing}
            onChange={() => onToggle(!item.done)}
            aria-label={
              item.done
                ? `Mark “${item.text}” as not done`
                : `Mark “${item.text}” as done`
            }
          />
          <span className="item-text">{item.text}</span>
          <div className="item-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={startEditing}
              disabled={controlsDisabled}
              aria-label={`Edit item: ${item.text}`}
              title="Edit item"
            >
              <PencilIcon size={17} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-danger"
              onClick={() => void handleDelete()}
              disabled={controlsDisabled}
              aria-label={`Delete item: ${item.text}`}
              title="Delete item"
            >
              {deleting ? <span className="btn-spinner btn-spinner-dark" aria-hidden="true" /> : <TrashIcon size={17} />}
            </button>
          </div>
        </>
      )}
    </li>
  );
}
