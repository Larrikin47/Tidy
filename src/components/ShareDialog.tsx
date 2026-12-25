import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type { Share } from '../types';
import { emailError, normalizeEmail } from '../lib/validation';
import {
  AlertCircleIcon,
  CheckCircleIcon,
  CloseIcon,
  ShareIcon,
  TrashIcon,
  UsersIcon,
} from './Icons';

type ShareDialogProps = {
  open: boolean;
  listName: string;
  shares: readonly Share[];
  onShare: (email: string) => Promise<string | null>;
  onRemove: (memberUserId: string) => Promise<string | null>;
  onClose: () => void;
};

/**
 * Owner-only sharing manager. Native <dialog> gives us a focus trap, Escape to
 * close and focus restoration; invites/removals are persisted through RPCs.
 */
export function ShareDialog({
  open,
  listName,
  shares,
  onShare,
  onRemove,
  onClose,
}: ShareDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const errorId = useId();

  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const focusEmailWhenIdle = useRef(false);

  const busy = sharing || removingId !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      // showModal() focuses the close button first; put the cursor straight
      // into the invite field so typing an address takes one step.
      emailRef.current?.focus();
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setEmail('');
    setError(null);
    setSuccess(null);
    setSharing(false);
    setRemovingId(null);
    focusEmailWhenIdle.current = false;
  }, [open]);

  useEffect(() => {
    if (open && !busy && focusEmailWhenIdle.current) {
      focusEmailWhenIdle.current = false;
      emailRef.current?.focus();
    }
  }, [open, busy]);

  function requestClose() {
    if (busy) return;
    onClose();
  }

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const validation = emailError(email);
    if (validation) {
      setError(validation);
      setSuccess(null);
      emailRef.current?.focus();
      return;
    }

    const normalized = normalizeEmail(email);
    setSharing(true);
    setError(null);
    setSuccess(null);
    const outcome = await onShare(normalized);
    setSharing(false);
    if (outcome) {
      setError(outcome);
      focusEmailWhenIdle.current = true;
      return;
    }
    setEmail('');
    setSuccess(`Shared with ${normalized}. They can now open this list.`);
    focusEmailWhenIdle.current = true;
  }

  async function handleRemove(share: Share) {
    if (busy) return;
    setRemovingId(share.user_id);
    setError(null);
    setSuccess(null);
    const outcome = await onRemove(share.user_id);
    setRemovingId(null);
    if (outcome) {
      setError(outcome);
      return;
    }
    setSuccess(`Removed access for ${share.email}.`);
  }

  return (
    <dialog
      ref={dialogRef}
      className="share-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div className="share-content">
        <div className="share-top">
          <span className="share-icon" aria-hidden="true">
            <UsersIcon size={22} />
          </span>
          <button
            type="button"
            className="icon-btn share-close"
            onClick={requestClose}
            disabled={busy}
            aria-label="Close sharing dialog"
            title="Close"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <h2 id={titleId}>Share “{listName}”</h2>
        <p id={descriptionId} className="share-lead">
          Invite someone with a Tidy account. They can add, tick, edit, reorder
          and delete items. Only you can rename, delete or share the list.
        </p>

        {error ? (
          <p id={errorId} className="form-alert share-alert" role="alert">
            <AlertCircleIcon size={18} />
            <span>{error}</span>
          </p>
        ) : null}
        {success ? (
          <p className="share-success" role="status">
            <CheckCircleIcon size={18} />
            <span>{success}</span>
          </p>
        ) : null}

        <form className="share-form" onSubmit={handleInvite} noValidate>
          <div className="field">
            <label htmlFor="share-email">Invite by email</label>
            <div className="share-row">
              <input
                ref={emailRef}
                id="share-email"
                name="shareEmail"
                type="email"
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="name@example.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (error) setError(null);
                  if (success) setSuccess(null);
                }}
                disabled={busy}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                className={error ? 'has-error' : undefined}
              />
              <button type="submit" className="btn btn-accent share-submit" disabled={busy}>
                {sharing ? (
                  <>
                    <span className="btn-spinner" aria-hidden="true" />
                    Sharing…
                  </>
                ) : (
                  <>
                    <ShareIcon size={17} />
                    Share list
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        <div className="share-people">
          <h3>People with access</h3>
          {shares.length === 0 ? (
            <p className="share-empty">
              Not shared with anyone yet. Only you can see this list.
            </p>
          ) : (
            <ul className="share-list">
              {shares.map((share) => {
                const removing = removingId === share.user_id;
                return (
                  <li key={share.user_id} className="share-person">
                    <span className="share-avatar" aria-hidden="true">
                      {share.email.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="share-person-email">{share.email}</span>
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      onClick={() => void handleRemove(share)}
                      disabled={busy}
                      aria-label={`Remove access for ${share.email}`}
                      title="Remove access"
                    >
                      {removing ? (
                        <span className="btn-spinner btn-spinner-dark" aria-hidden="true" />
                      ) : (
                        <TrashIcon size={17} />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="share-foot">
          <button
            type="button"
            className="btn btn-outlined"
            onClick={requestClose}
            disabled={busy}
          >
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
