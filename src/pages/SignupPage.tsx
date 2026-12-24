import { useRef, useState, type FormEvent } from 'react';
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
import { PasswordField } from '../components/PasswordField';
import { AlertCircleIcon, ArrowRightIcon } from '../components/Icons';

type FieldErrors = {
  email?: string;
  password?: string;
  confirmPassword?: string;
};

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

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  function focusAlert() {
    window.requestAnimationFrame(() => alertRef.current?.focus());
  }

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
      });

      if (error) {
        const info = getAuthErrorInfo(error, 'signup');
        setFormError(info.message);
        setShowLoginLink(Boolean(info.duplicate));
        setSubmitting(false);
        focusAlert();
        return;
      }

      if (!data.session) {
        // Fallback for projects where "Confirm email" was left enabled.
        // With auto-confirm on (the documented setup), a session is returned.
        setFormError(
          'Your account was created, but this project still requires email confirmation. Confirm your email or turn off “Confirm email” in Supabase Auth settings, then log in.',
        );
        setSubmitting(false);
        focusAlert();
        return;
      }

      navigate(from, { replace: true });
    } catch {
      setFormError('We couldn’t reach the server. Check your connection and try again.');
      setSubmitting(false);
      focusAlert();
    }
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
