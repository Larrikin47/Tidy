import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { safeRedirect } from '../lib/authErrors';
import { Brand } from './Brand';

export function FullPageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="full-loader" role="status" aria-live="polite">
      <div className="full-loader-inner">
        <Brand size="md" />
        <span className="spinner" aria-hidden="true" />
        <span className="full-loader-label">{label}</span>
      </div>
    </div>
  );
}

/**
 * Wrap every private route. While auth is resolving we render no app content;
 * when signed out we replace the location outright, so protected pages never
 * mount or fetch data.
 */
export function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader label="Checking your session…" />;
  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }
  // Keying by user id guarantees that all private state (lists, toasts,
  // in-flight requests) is discarded if the authenticated user ever changes
  // without the route unmounting first.
  return <Outlet key={user.id} />;
}

/** Login/sign-up pages: signed-in users are sent straight into the app. */
export function PublicOnly() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader label="Checking your session…" />;
  if (user) {
    const state = location.state as { from?: unknown } | null;
    return <Navigate to={safeRedirect(state?.from)} replace />;
  }
  return <Outlet />;
}
