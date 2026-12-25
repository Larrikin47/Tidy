import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { initialPageUrl } from '../lib/initialUrl';
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  MailIcon,
} from '../components/Icons';

type OtpType = 'signup' | 'invite' | 'magiclink' | 'recovery' | 'email_change' | 'email';

const OTP_TYPES: readonly OtpType[] = [
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
];

function resolveOtpType(value: string | null): OtpType {
  return OTP_TYPES.includes(value as OtpType) ? (value as OtpType) : 'email';
}

type LinkParams = {
  hasAny: boolean;
  error: string | null;
  code: string | null;
  tokenHash: string | null;
  type: string | null;
  accessToken: string | null;
};

function readLinkParams(search: string, hash: string): LinkParams {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ''));
  const pick = (...keys: string[]): string | null => {
    for (const key of keys) {
      const value = query.get(key) ?? fragment.get(key);
      if (value) return value;
    }
    return null;
  };

  const error = pick('error_description', 'error_code', 'error');
  const code = pick('code');
  const tokenHash = pick('token_hash', 'token');
  const type = pick('type');
  const accessToken = pick('access_token');
  const hasAny = Boolean(error || code || tokenHash || type || accessToken);

  return { hasAny, error, code, tokenHash, type, accessToken };
}

function captureLinkParams(): LinkParams {
  const live = readLinkParams(window.location.search, window.location.hash);
  if (live.hasAny) return live;
  const initial = readLinkParams(initialPageUrl.search, initialPageUrl.hash);
  if (initial.hasAny) return initial;
  return live;
}

const EXPIRED_MESSAGE =
  'This link has expired or has already been used. Go back to login to get a fresh one.';
const UNREACHABLE_MESSAGE =
  'We couldn’t check that link right now. Check your connection and try again.';

type Phase = 'working' | 'success' | 'error';

export function AuthConfirmPage() {
  useDocumentTitle('Email link · Tidy');
  const { user, loading } = useAuth();

  const capturedRef = useRef<LinkParams | null>(null);
  if (capturedRef.current === null) capturedRef.current = captureLinkParams();
  const captured = capturedRef.current;

  const [phase, setPhase] = useState<Phase>('working');
  const [errorMessage, setErrorMessage] = useState('');
  const startedRef = useRef(false);

  useEffect(() => {
    if (loading || startedRef.current) return;
    startedRef.current = true;
    let active = true;

    async function finishWithError(message: string) {
      if (!active) return;
      setErrorMessage(message);
      setPhase('error');
    }

    async function run() {
      if (captured.error) {
        await finishWithError(EXPIRED_MESSAGE);
        return;
      }

      if (captured.tokenHash) {
        try {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: captured.tokenHash,
            type: resolveOtpType(captured.type),
          });
          if (!active) return;
          if (error) {
            await finishWithError(EXPIRED_MESSAGE);
            return;
          }
          setPhase('success');
        } catch {
          await finishWithError(UNREACHABLE_MESSAGE);
        }
        return;
      }

      // PKCE links arrive with ?code=. The Supabase client normally exchanges
      // it during start-up; if it is still in the address bar, finish it here.
      if (captured.code && !user) {
        const liveCode = new URLSearchParams(window.location.search).get('code');
        if (!liveCode) {
          await finishWithError(EXPIRED_MESSAGE);
          return;
        }
        try {
          const { error } = await supabase.auth.exchangeCodeForSession(liveCode);
          if (!active) return;
          if (error) {
            await finishWithError(EXPIRED_MESSAGE);
            return;
          }
          setPhase('success');
        } catch {
          await finishWithError(UNREACHABLE_MESSAGE);
        }
        return;
      }

      // Implicit links (#access_token=…) are consumed by the client during
      // start-up. If a session exists and the URL carried auth details, we're in.
      if (user && captured.hasAny) {
        setPhase('success');
        return;
      }

      await finishWithError(
        'This link is missing its verification details. Go back to login and request a new email.',
      );
    }

    void run();
    return () => {
      active = false;
    };
  }, [captured, loading, user]);

  if (phase === 'working') {
    return (
      <div className="auth-form-view">
        <div className="auth-success-icon auth-success-icon-quiet" aria-hidden="true">
          <MailIcon size={24} />
        </div>
        <p className="eyebrow">Email link</p>
        <h1>Checking your link…</h1>
        <p className="auth-inline-loader" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>One moment.</span>
        </p>
      </div>
    );
  }

  if (phase === 'success') {
    return (
      <div className="auth-form-view">
        <div className="auth-success-icon" aria-hidden="true">
          <CheckCircleIcon size={24} />
        </div>
        <p className="eyebrow">Email verified</p>
        <h1>You’re all set</h1>
        <p className="auth-lead">
          Your email is verified and your Tidy account is ready. Start with a
          short list and clear some headspace.
        </p>
        <div className="auth-actions-stack">
          <Link to="/" className="btn btn-accent btn-block btn-lg">
            Go to Tidy
            <ArrowRightIcon size={18} />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-form-view">
      <div className="auth-icon-warning" aria-hidden="true">
        <AlertCircleIcon size={24} />
      </div>
      <p className="eyebrow">Link problem</p>
      <h1>This link didn’t work</h1>
      <p className="auth-lead" role="alert">
        {errorMessage}
      </p>
      <div className="auth-actions-stack">
        <Link to="/login" className="btn btn-accent btn-block btn-lg">
          Back to login
        </Link>
        <Link to="/signup" className="btn btn-outlined btn-block">
          Create an account
        </Link>
      </div>
    </div>
  );
}
