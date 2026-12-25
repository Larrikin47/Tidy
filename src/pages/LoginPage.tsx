import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { emailError, normalizeEmail, passwordError } from '../lib/validation';
import { getAuthErrorInfo, safeRedirect } from '../lib/authErrors';
import { resendConfirmationEmail } from '../lib/authFlows';
import { PasswordField } from '../components/PasswordField';
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckCircleIcon,
} from '../components/Icons';

type FieldErrors = { email?: string; password?: string };
type Notice = { tone: 'success' | 'error'; message: string };

export function LoginPage() {
  useDocumentTitle('Log in · Tidy');
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const locationState = location.state as { from?: unknown; email?: unknown } | null;
  const stateEmail = typeof locationState?.email === 'string' ? locationState.email : '';
  const from = safeRedirect(locationState?.from);

  // Support /login?email=... as a convenience link (for example from the README).
  const queryEmail = searchParams.get('email') ?? '';
  const initialEmail = stateEmail || queryEmail;

  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [canResend, setCanResend] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<Notice | null>(null);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // Once a failed sign-in has re-enabled the field, move focus back to it so
  // the person can correct the password without reaching for the mouse. An
  // effect runs after the disabled attribute is removed from the DOM.
  useEffect(() => {
    if (submitting || !formError) return;
    passwordRef.current?.focus();
    passwordRef.current?.select();
  }, [formError, submitting]);

  function clearLoginError() {
    if (formError) setFormError(null);
    if (canResend) setCanResend(false);
    if (resendNotice) setResendNotice(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const nextErrors: FieldErrors = {};
    const nextEmailError = emailError(email);
    const nextPasswordError = passwordError(password, 'login');
    if (nextEmailError) nextErrors.email = nextEmailError;
    if (nextPasswordError) nextErrors.password = nextPasswordError;

    setErrors(nextErrors);
    setFormError(null);
    setCanResend(false);
    setResendNotice(null);

    if (nextErrors.email || nextErrors.password) {
      if (nextErrors.email) emailRef.current?.focus();
      else passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: normalizeEmail(email),
        password,
      });

      if (error) {
        const info = getAuthErrorInfo(error, 'login');
        setFormError(info.message);
        setCanResend(Boolean(info.unconfirmed));
        setSubmitting(false);
        return;
      }

      // PublicOnly also redirects once auth state updates; navigating here keeps
      // the intended destination deterministic.
      navigate(from, { replace: true });
    } catch {
      setFormError('We couldn’t reach the server. Check your connection and try again.');
      setSubmitting(false);
    }
  }

  async function handleResend() {
    if (resending) return;
    const validation = emailError(email);
    if (validation) {
      setFormError(validation);
      emailRef.current?.focus();
      return;
    }
    setResending(true);
    setResendNotice(null);
    const outcome = await resendConfirmationEmail(email);
    setResending(false);
    setResendNotice({
      tone: outcome.ok ? 'success' : 'error',
      message: outcome.message,
    });
  }

  return (
    <div className="auth-form-view">
      <p className="eyebrow">Welcome back</p>
      <h1>Log in to Tidy</h1>
      <p className="auth-lead">Pick up right where you left off.</p>

      {user ? null : (
        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {formError ? (
            <div className="form-alert" role="alert">
              <AlertCircleIcon size={18} />
              <span>{formError}</span>
            </div>
          ) : null}

          {canResend ? (
            <div className="auth-resend-box">
              <p>Didn’t get the email? Check your spam folder, or we can send a fresh link.</p>
              <button
                type="button"
                className="btn btn-outlined btn-sm"
                onClick={() => void handleResend()}
                disabled={resending}
              >
                {resending ? (
                  <>
                    <span className="btn-spinner btn-spinner-dark" aria-hidden="true" />
                    Sending…
                  </>
                ) : (
                  'Resend email'
                )}
              </button>
            </div>
          ) : null}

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

          <div className="field">
            <label htmlFor="login-email">Email</label>
            <input
              ref={emailRef}
              id="login-email"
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
                clearLoginError();
              }}
              disabled={submitting}
              required
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? 'login-email-error' : undefined}
              className={errors.email ? 'has-error' : undefined}
            />
            {errors.email ? (
              <p id="login-email-error" className="field-error" role="alert">
                {errors.email}
              </p>
            ) : null}
          </div>

          <PasswordField
            ref={passwordRef}
            id="login-password"
            name="password"
            label="Password"
            labelAction={
              <Link
                className="field-label-link"
                to="/forgot-password"
                state={email.trim() ? { email: normalizeEmail(email) } : undefined}
              >
                Forgot password?
              </Link>
            }
            value={password}
            onChange={(value) => {
              setPassword(value);
              if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
              clearLoginError();
            }}
            error={errors.password}
            autoComplete="current-password"
            disabled={submitting}
          />

          <button type="submit" className="btn btn-accent btn-block btn-lg" disabled={submitting}>
            {submitting ? (
              <>
                <span className="btn-spinner" aria-hidden="true" />
                Logging in…
              </>
            ) : (
              <>
                Log in
                <ArrowRightIcon size={18} />
              </>
            )}
          </button>
        </form>
      )}

      <p className="auth-switch">
        New to Tidy?{' '}
        <Link to="/signup" state={locationState?.from ? { from: locationState.from } : undefined}>
          Create an account
        </Link>
      </p>
    </div>
  );
}
