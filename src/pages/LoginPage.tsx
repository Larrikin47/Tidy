import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { emailError, normalizeEmail, passwordError } from '../lib/validation';
import { getAuthErrorInfo, safeRedirect } from '../lib/authErrors';
import { PasswordField } from '../components/PasswordField';
import { AlertCircleIcon, ArrowRightIcon } from '../components/Icons';

type FieldErrors = { email?: string; password?: string };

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

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  function focusPassword() {
    // The field is disabled while submitting, so wait for it to be re-enabled
    // before moving focus back to it.
    window.requestAnimationFrame(() => {
      passwordRef.current?.focus();
      passwordRef.current?.select();
    });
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
        setFormError(getAuthErrorInfo(error, 'login').message);
        setSubmitting(false);
        focusPassword();
        return;
      }

      // PublicOnly also redirects once auth state updates; navigating here keeps
      // the intended destination deterministic.
      navigate(from, { replace: true });
    } catch {
      setFormError('We couldn’t reach the server. Check your connection and try again.');
      setSubmitting(false);
      focusPassword();
    }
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
                if (formError) setFormError(null);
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
            value={password}
            onChange={(value) => {
              setPassword(value);
              if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
              if (formError) setFormError(null);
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
