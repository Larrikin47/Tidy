import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type { Item } from '../types';
import { useToast } from '../context/ToastContext';
import { describeDueDate } from '../lib/dates';
import { dueDateError, itemTextError } from '../lib/validation';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CalendarIcon,
  GripIcon,
  PencilIcon,
  TrashIcon,
} from './Icons';

export type ItemReorderControls = {
  canMoveUp: boolean;
  canMoveDown: boolean;
  disabled: boolean;
  dragging: boolean;
  dropTarget: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLLIElement>) => void;
  onDrop: (event: DragEvent<HTMLLIElement>) => void;
};

type ItemRowProps = {
  item: Item;
  toggling: boolean;
  onToggle: (nextDone: boolean) => void;
  onEdit: (text: string, dueDate: string | null) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
  reorder?: ItemReorderControls;
};

type ErrorField = 'text' | 'due';

export function ItemRow({
  item,
  toggling,
  onToggle,
  onEdit,
  onDelete,
  reorder,
}: ItemRowProps) {
  const { showToast } = useToast();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const [draftDue, setDraftDue] = useState(item.due_date ?? '');
  const [editError, setEditError] = useState<string | null>(null);
  const [editErrorField, setEditErrorField] = useState<ErrorField | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const editInputRef = useRef<HTMLInputElement>(null);
  const dueInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) return;
    const input = editInputRef.current;
    if (!input) return;
    input.focus();
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }, [editing]);

  // Fields are disabled while saving; once usable again, put focus back on the
  // field that needs attention so the error can be fixed from the keyboard.
  useEffect(() => {
    if (!editing || saving || !editError) return;
    if (editErrorField === 'due') dueInputRef.current?.focus();
    else editInputRef.current?.focus();
  }, [editing, saving, editError, editErrorField]);

  function startEditing() {
    setDraft(item.text);
    setDraftDue(item.due_date ?? '');
    setEditError(null);
    setEditErrorField(null);
    setEditing(true);
  }

  function cancelEditing() {
    if (saving) return;
    setEditing(false);
    setDraft(item.text);
    setDraftDue(item.due_date ?? '');
    setEditError(null);
    setEditErrorField(null);
  }

  async function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const textValidation = itemTextError(draft);
    if (textValidation) {
      setEditError(textValidation);
      setEditErrorField('text');
      editInputRef.current?.focus();
      return;
    }

    const dueValidation = dueDateError(draftDue);
    if (dueValidation) {
      setEditError(dueValidation);
      setEditErrorField('due');
      dueInputRef.current?.focus();
      return;
    }

    const trimmed = draft.trim();
    const nextDue = draftDue.trim() || null;
    if (trimmed === item.text && nextDue === item.due_date) {
      setEditing(false);
      setEditError(null);
      setEditErrorField(null);
      return;
    }

    setEditError(null);
    setEditErrorField(null);
    setSaving(true);
    const error = await onEdit(trimmed, nextDue);
    setSaving(false);
    if (error) {
      setEditError(error);
      setEditErrorField('text');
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

  function handleDragStart(event: DragEvent<HTMLSpanElement>) {
    if (!reorder || reorder.disabled || controlsDisabled) {
      event.preventDefault();
      return;
    }
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', item.id);
    } catch {
      // Some browsers restrict custom drag data; reordering still works via state.
    }
    reorder.onDragStart();
  }

  const controlsDisabled = toggling || deleting || saving;
  const due = describeDueDate(item.due_date, { done: item.done });

  const rowClasses = [
    'item-row',
    item.done ? 'is-done' : '',
    editing ? 'is-editing' : '',
    reorder ? 'has-reorder' : '',
    reorder?.dragging ? 'is-dragging' : '',
    reorder?.dropTarget ? 'is-drop-target' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <li
      className={rowClasses}
      data-done={item.done}
      onDragOver={reorder?.onDragOver}
      onDrop={reorder?.onDrop}
    >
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
              if (editError && editErrorField !== 'due') {
                setEditError(null);
                setEditErrorField(null);
              }
            }}
            onKeyDown={handleEditKeyDown}
            autoComplete="off"
            disabled={saving}
            aria-invalid={editError && editErrorField === 'text' ? true : undefined}
            aria-describedby={editError ? `edit-item-error-${item.id}` : undefined}
            className={`edit-text-input${editError && editErrorField === 'text' ? ' has-error' : ''}`}
          />
          <div className="due-input-wrap edit-due-wrap">
            <CalendarIcon size={16} />
            <label htmlFor={`edit-item-due-${item.id}`} className="sr-only">
              Edit due date
            </label>
            <input
              ref={dueInputRef}
              id={`edit-item-due-${item.id}`}
              name="dueDate"
              type="date"
              value={draftDue}
              onChange={(event) => {
                setDraftDue(event.target.value);
                if (editError && editErrorField === 'due') {
                  setEditError(null);
                  setEditErrorField(null);
                }
              }}
              onKeyDown={handleEditKeyDown}
              disabled={saving}
              aria-invalid={editError && editErrorField === 'due' ? true : undefined}
              aria-describedby={editError ? `edit-item-error-${item.id}` : undefined}
              className={editError && editErrorField === 'due' ? 'has-error' : undefined}
            />
          </div>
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
          {reorder ? (
            <span
              className="drag-handle"
              draggable={!reorder.disabled && !controlsDisabled}
              onDragStart={handleDragStart}
              onDragEnd={reorder.onDragEnd}
              title="Drag to reorder"
              aria-hidden="true"
            >
              <GripIcon size={16} />
            </span>
          ) : null}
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
          <div className="item-body">
            <span className="item-text">{item.text}</span>
            {due ? (
              <span className={`due-chip due-chip-${due.tone}`}>
                <CalendarIcon size={13} />
                <span>{due.label}</span>
              </span>
            ) : null}
          </div>
          <div className="item-actions">
            {reorder ? (
              <div className="reorder-buttons" role="group" aria-label={`Reorder ${item.text}`}>
                <button
                  type="button"
                  className="icon-btn reorder-btn"
                  onClick={reorder.onMoveUp}
                  disabled={!reorder.canMoveUp || reorder.disabled || controlsDisabled}
                  aria-label={`Move “${item.text}” up`}
                  title="Move up"
                >
                  <ArrowUpIcon size={17} />
                </button>
                <button
                  type="button"
                  className="icon-btn reorder-btn"
                  onClick={reorder.onMoveDown}
                  disabled={!reorder.canMoveDown || reorder.disabled || controlsDisabled}
                  aria-label={`Move “${item.text}” down`}
                  title="Move down"
                >
                  <ArrowDownIcon size={17} />
                </button>
              </div>
            ) : null}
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
              {deleting ? (
                <span className="btn-spinner btn-spinner-dark" aria-hidden="true" />
              ) : (
                <TrashIcon size={17} />
              )}
            </button>
          </div>
        </>
      )}
    </li>
  );
}
