import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import {
  PASSWORD_MIN,
  confirmPasswordError,
  emailError,
  normalizeEmail,
  passwordError,
} from '../lib/validation';
import { getAuthErrorInfo, safeRedirect } from '../lib/authErrors';
import { AUTH_CONFIRM_PATH, authRedirectUrl, resendConfirmationEmail } from '../lib/authFlows';
import { PasswordField } from '../components/PasswordField';
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  MailIcon,
} from '../components/Icons';

type FieldErrors = {
  email?: string;
  password?: string;
  confirmPassword?: string;
};

type Notice = { tone: 'success' | 'error'; message: string };

export function SignupPage() {
  useDocumentTitle('Create account · Tidy');
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as { from?: unknown } | null;
  const from = safeRedirect(locationState?.from);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [showLoginLink, setShowLoginLink] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // When a project verifies email addresses first, sign-up returns no session.
  // We switch to a clear "check your email" step instead of treating that as
  // an error or asking the visitor to change any project settings.
  const [awaitingEmail, setAwaitingEmail] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<Notice | null>(null);
  const [resending, setResending] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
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

    const nextErrors: FieldErrors = {};
    const nextEmailError = emailError(email);
    const nextPasswordError = passwordError(password, 'signup');
    const nextConfirmError = confirmPasswordError(password, confirmPassword);
    if (nextEmailError) nextErrors.email = nextEmailError;
    if (nextPasswordError) nextErrors.password = nextPasswordError;
    if (nextConfirmError) nextErrors.confirmPassword = nextConfirmError;

    setErrors(nextErrors);
    setFormError(null);
    setShowLoginLink(false);

    if (nextErrors.email || nextErrors.password || nextErrors.confirmPassword) {
      if (nextErrors.email) emailRef.current?.focus();
      else if (nextErrors.password) passwordRef.current?.focus();
      else confirmRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const normalizedEmail = normalizeEmail(email);
      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: { emailRedirectTo: authRedirectUrl(AUTH_CONFIRM_PATH) },
      });

      if (error) {
        const info = getAuthErrorInfo(error, 'signup');
        setFormError(info.message);
        setShowLoginLink(Boolean(info.duplicate));
        setSubmitting(false);
        return;
      }

      if (!data.session) {
        setAwaitingEmail(normalizedEmail);
        setResendNotice(null);
        setPassword('');
        setConfirmPassword('');
        setSubmitting(false);
        return;
      }

      navigate(from, { replace: true });
    } catch {
      setFormError('We couldn’t reach the server. Check your connection and try again.');
      setSubmitting(false);
    }
  }

  async function handleResend() {
    if (!awaitingEmail || resending) return;
    setResending(true);
    setResendNotice(null);
    const outcome = await resendConfirmationEmail(awaitingEmail);
    setResending(false);
    setResendNotice({
      tone: outcome.ok ? 'success' : 'error',
      message: outcome.message,
    });
  }

  function useDifferentEmail() {
    focusEmailAfterPanel.current = true;
    setAwaitingEmail(null);
    setResendNotice(null);
    setErrors({});
    setFormError(null);
    setShowLoginLink(false);
  }

  if (awaitingEmail) {
    return (
      <div className="auth-form-view">
        <div className="auth-success-icon" aria-hidden="true">
          <MailIcon size={24} />
        </div>
        <p className="eyebrow">One last step</p>
        <h1>Check your email</h1>
        <p className="auth-lead">
          We sent a link to <strong>{awaitingEmail}</strong>. Open it to finish
          setting up your Tidy account.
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
          Already followed the link?{' '}
          <Link to="/login" state={{ email: awaitingEmail, ...(from !== '/' ? { from } : {}) }}>
            Log in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="auth-form-view">
      <p className="eyebrow">Start fresh</p>
      <h1>Create your Tidy account</h1>
      <p className="auth-lead">One account, your own private lists, no clutter.</p>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {formError ? (
          <div className="form-alert" role="alert" tabIndex={-1} ref={alertRef}>
            <AlertCircleIcon size={18} />
            <span>
              {formError}
              {showLoginLink ? (
                <>
                  {' '}
                  <Link
                    className="inline-link"
                    to="/login"
                    state={{
                      email: normalizeEmail(email),
                      ...(from !== '/' ? { from } : {}),
                    }}
                  >
                    Log in instead
                  </Link>
                </>
              ) : null}
            </span>
          </div>
        ) : null}

        <div className="field">
          <label htmlFor="signup-email">Email</label>
          <input
            ref={emailRef}
            id="signup-email"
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
              if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
              if (formError) {
                setFormError(null);
                setShowLoginLink(false);
              }
            }}
            disabled={submitting}
            required
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? 'signup-email-error' : undefined}
            className={errors.email ? 'has-error' : undefined}
          />
          {errors.email ? (
            <p id="signup-email-error" className="field-error" role="alert">
              {errors.email}
            </p>
          ) : null}
        </div>

        <PasswordField
          ref={passwordRef}
          id="signup-password"
          name="password"
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
            if (formError) {
              setFormError(null);
              setShowLoginLink(false);
            }
          }}
          error={errors.password}
          hint={`At least ${PASSWORD_MIN} characters.`}
          autoComplete="new-password"
          disabled={submitting}
        />

        <PasswordField
          ref={confirmRef}
          id="signup-confirm-password"
          name="confirmPassword"
          label="Confirm password"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            if (errors.confirmPassword) {
              setErrors((current) => ({ ...current, confirmPassword: undefined }));
            }
            if (formError) {
              setFormError(null);
              setShowLoginLink(false);
            }
          }}
          error={errors.confirmPassword}
          autoComplete="new-password"
          disabled={submitting}
        />

        <button type="submit" className="btn btn-accent btn-block btn-lg" disabled={submitting}>
          {submitting ? (
            <>
              <span className="btn-spinner" aria-hidden="true" />
              Creating account…
            </>
          ) : (
            <>
              Create account
              <ArrowRightIcon size={18} />
            </>
          )}
        </button>
      </form>

      <p className="auth-switch">
        Already have an account?{' '}
        <Link to="/login" state={from !== '/' ? { from } : undefined}>
          Log in
        </Link>
      </p>
    </div>
  );
}
