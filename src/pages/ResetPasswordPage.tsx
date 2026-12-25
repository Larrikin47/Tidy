import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import {
  confirmPasswordError,
  passwordError,
} from '../lib/validation';
import { getAuthErrorInfo } from '../lib/authErrors';
import { PasswordField } from '../components/PasswordField';
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckCircleIcon,
} from '../components/Icons';

type FieldErrors = { password?: string; confirmPassword?: string };

function linkHasError(search: string, hash: string): boolean {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ''));
  return (
    query.has('error') ||
    query.has('error_code') ||
    query.has('error_description') ||
    fragment.has('error') ||
    fragment.has('error_code') ||
    fragment.has('error_description')
  );
}

export function ResetPasswordPage() {
  useDocumentTitle('Choose a new password · Tidy');
  const { user, loading } = useAuth();
  const location = useLocation();

  const [linkError] = useState(() => linkHasError(location.search, location.hash));
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  // The alert is rendered only once an error exists, so wait for the commit
  // rather than assuming the next animation frame can see it and focus it.
  useEffect(() => {
    if (!submitting && formError) alertRef.current?.focus();
  }, [formError, submitting]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const nextErrors: FieldErrors = {};
    const nextPasswordError = passwordError(password, 'signup');
    const nextConfirmError = confirmPasswordError(password, confirmPassword);
    if (nextPasswordError) nextErrors.password = nextPasswordError;
    if (nextConfirmError) nextErrors.confirmPassword = nextConfirmError;
    setErrors(nextErrors);
    setFormError(null);

    if (nextErrors.password || nextErrors.confirmPassword) {
      if (nextErrors.password) passwordRef.current?.focus();
      else confirmRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      setSubmitting(false);
      if (error) {
        setFormError(getAuthErrorInfo(error, 'password').message);
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setErrors({});
      setDone(true);
    } catch {
      setSubmitting(false);
      setFormError('We couldn’t reach the server. Check your connection and try again.');
    }
  }

  if (loading) {
    return (
      <div className="auth-form-view">
        <p className="eyebrow">Password reset</p>
        <h1>Checking your link…</h1>
        <p className="auth-inline-loader" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>One moment.</span>
        </p>
      </div>
    );
  }

  if (done) {
    return (
      <div className="auth-form-view">
        <div className="auth-success-icon" aria-hidden="true">
          <CheckCircleIcon size={24} />
        </div>
        <p className="eyebrow">Password updated</p>
        <h1>Your password is changed</h1>
        <p className="auth-lead">
          Use your new password next time you log in. You’re still signed in on
          this device, so you can pick up where you left off.
        </p>
        <div className="auth-actions-stack">
          <Link to="/" className="btn btn-accent btn-block btn-lg">
            Go to your lists
            <ArrowRightIcon size={18} />
          </Link>
        </div>
      </div>
    );
  }

  if (!user || linkError) {
    return (
      <div className="auth-form-view">
        <div className="auth-icon-warning" aria-hidden="true">
          <AlertCircleIcon size={24} />
        </div>
        <p className="eyebrow">Link problem</p>
        <h1>That reset link didn’t work</h1>
        <p className="auth-lead">
          It may have expired or already been used. Request a fresh link and
          try again.
        </p>
        <div className="auth-actions-stack">
          <Link to="/forgot-password" className="btn btn-accent btn-block btn-lg">
            Request a new link
          </Link>
          <Link to="/login" className="btn btn-outlined btn-block">
            Back to login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-form-view">
      <p className="eyebrow">Password reset</p>
      <h1>Choose a new password</h1>
      <p className="auth-lead">
        Enter a new password for <strong>{user.email}</strong>.
      </p>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {formError ? (
          <div className="form-alert" role="alert" tabIndex={-1} ref={alertRef}>
            <AlertCircleIcon size={18} />
            <span>{formError}</span>
          </div>
        ) : null}

        <PasswordField
          ref={passwordRef}
          id="new-password"
          name="newPassword"
          label="New password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
            if (formError) setFormError(null);
          }}
          error={errors.password}
          hint="At least 8 characters."
          autoComplete="new-password"
          disabled={submitting}
        />

        <PasswordField
          ref={confirmRef}
          id="confirm-new-password"
          name="confirmNewPassword"
          label="Confirm new password"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            if (errors.confirmPassword) {
              setErrors((current) => ({ ...current, confirmPassword: undefined }));
            }
            if (formError) setFormError(null);
          }}
          error={errors.confirmPassword}
          autoComplete="new-password"
          disabled={submitting}
        />

        <button type="submit" className="btn btn-accent btn-block btn-lg" disabled={submitting}>
          {submitting ? (
            <>
              <span className="btn-spinner" aria-hidden="true" />
              Updating…
            </>
          ) : (
            <>
              Update password
              <ArrowRightIcon size={18} />
            </>
          )}
        </button>
      </form>
    </div>
  );
}
