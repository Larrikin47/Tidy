import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { emailError, normalizeEmail } from '../lib/validation';
import { getAuthErrorInfo } from '../lib/authErrors';
import { RESET_PASSWORD_PATH, authRedirectUrl } from '../lib/authFlows';
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  MailIcon,
} from '../components/Icons';

type Notice = { tone: 'success' | 'error'; message: string };

export function ForgotPasswordPage() {
  useDocumentTitle('Reset password · Tidy');
  const location = useLocation();
  const locationState = location.state as { email?: unknown } | null;
  const initialEmail = typeof locationState?.email === 'string' ? locationState.email : '';

  const [email, setEmail] = useState(initialEmail);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Once a reset email is requested we switch to a calm “check your email”
  // step with resend, without revealing whether an account exists.
  const [awaitingEmail, setAwaitingEmail] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<Notice | null>(null);
  const [resending, setResending] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const focusEmailAfterPanel = useRef(false);

  useEffect(() => {
    if (!awaitingEmail && focusEmailAfterPanel.current) {
      focusEmailAfterPanel.current = false;
      emailRef.current?.focus();
    }
  }, [awaitingEmail]);

  // The alert is rendered only once an error exists, so wait for the commit
  // rather than assuming the next animation frame can see it and focus it.
  useEffect(() => {
    if (!submitting && formError) alertRef.current?.focus();
  }, [formError, submitting]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const validation = emailError(email);
    if (validation) {
      setFieldError(validation);
      setFormError(null);
      emailRef.current?.focus();
      return;
    }

    const normalizedEmail = normalizeEmail(email);
    setFieldError(null);
    setFormError(null);
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: authRedirectUrl(RESET_PASSWORD_PATH),
      });
      setSubmitting(false);
      if (error) {
        setFormError(getAuthErrorInfo(error, 'reset').message);
        return;
      }
      setAwaitingEmail(normalizedEmail);
      setResendNotice(null);
    } catch {
      setSubmitting(false);
      setFormError('We couldn’t reach the server. Check your connection and try again.');
    }
  }

  async function handleResend() {
    if (!awaitingEmail || resending) return;
    setResending(true);
    setResendNotice(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(awaitingEmail, {
        redirectTo: authRedirectUrl(RESET_PASSWORD_PATH),
      });
      setResending(false);
      if (error) {
        setResendNotice({
          tone: 'error',
          message: getAuthErrorInfo(error, 'reset').message,
        });
        return;
      }
      setResendNotice({
        tone: 'success',
        message: `Email sent to ${awaitingEmail}. Check your inbox for the new link.`,
      });
    } catch {
      setResending(false);
      setResendNotice({
        tone: 'error',
        message: 'We couldn’t reach the server. Check your connection and try again.',
      });
    }
  }

  function useDifferentEmail() {
    focusEmailAfterPanel.current = true;
    setAwaitingEmail(null);
    setResendNotice(null);
    setFieldError(null);
    setFormError(null);
  }

  if (awaitingEmail) {
    return (
      <div className="auth-form-view">
        <div className="auth-success-icon" aria-hidden="true">
          <MailIcon size={24} />
        </div>
        <p className="eyebrow">Password reset</p>
        <h1>Check your email</h1>
        <p className="auth-lead">
          If a Tidy account exists for <strong>{awaitingEmail}</strong>, we sent
          a link to choose a new password. Open it to finish.
        </p>

        {resendNotice ? (
          <p
            className={`auth-notice auth-notice-${resendNotice.tone}`}
            role={resendNotice.tone === 'error' ? 'alert' : 'status'}
          >
            {resendNotice.tone === 'success' ? (
              <CheckCircleIcon size={18} />
            ) : (
              <AlertCircleIcon size={18} />
            )}
            <span>{resendNotice.message}</span>
          </p>
        ) : null}

        <div className="auth-actions-stack">
          <button
            type="button"
            className="btn btn-accent btn-block btn-lg"
            onClick={() => void handleResend()}
            disabled={resending}
          >
            {resending ? (
              <>
                <span className="btn-spinner" aria-hidden="true" />
                Sending…
              </>
            ) : (
              'Resend email'
            )}
          </button>
          <button
            type="button"
            className="btn btn-outlined btn-block"
            onClick={useDifferentEmail}
            disabled={resending}
          >
            Use a different email
          </button>
        </div>

        <p className="auth-switch">
          Remembered it?{' '}
          <Link to="/login" state={{ email: awaitingEmail }}>
            Back to login
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="auth-form-view">
      <p className="eyebrow">Password reset</p>
      <h1>Reset your password</h1>
      <p className="auth-lead">
        Enter the email you use for Tidy and we’ll send you a link to choose a
        new password.
      </p>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {formError ? (
          <div className="form-alert" role="alert" tabIndex={-1} ref={alertRef}>
            <AlertCircleIcon size={18} />
            <span>{formError}</span>
          </div>
        ) : null}

        <div className="field">
          <label htmlFor="reset-email">Email</label>
          <input
            ref={emailRef}
            id="reset-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@example.com"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (fieldError) setFieldError(null);
              if (formError) setFormError(null);
            }}
            disabled={submitting}
            required
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? 'reset-email-error' : undefined}
            className={fieldError ? 'has-error' : undefined}
          />
          {fieldError ? (
            <p id="reset-email-error" className="field-error" role="alert">
              {fieldError}
            </p>
          ) : null}
        </div>

        <button type="submit" className="btn btn-accent btn-block btn-lg" disabled={submitting}>
          {submitting ? (
            <>
              <span className="btn-spinner" aria-hidden="true" />
              Sending…
            </>
          ) : (
            <>
              Send reset link
              <ArrowRightIcon size={18} />
            </>
          )}
        </button>
      </form>

      <p className="auth-switch">
        <Link
          to="/login"
          state={email.trim() ? { email: normalizeEmail(email) } : undefined}
        >
          <ArrowLeftIcon size={14} className="inline-icon" />
          Back to login
        </Link>
      </p>
    </div>
  );
}
