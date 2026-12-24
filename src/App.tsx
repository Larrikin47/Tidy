import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { AuthLayout } from './components/AuthLayout';
import { ConfigError } from './components/ConfigError';
import { PublicOnly, RequireAuth } from './components/RouteGuards';
import { AuthProvider } from './context/AuthContext';
import { ListsProvider } from './context/ListsContext';
import { ToastProvider } from './context/ToastContext';
import { isSupabaseConfigured } from './lib/env';
import { HomePage } from './pages/HomePage';
import { ListPage } from './pages/ListPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';

export function App() {
  if (!isSupabaseConfigured) {
    return <ConfigError />;
  }

  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route element={<PublicOnly />}>
              <Route element={<AuthLayout />}>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/signup" element={<SignupPage />} />
              </Route>
            </Route>

            <Route element={<RequireAuth />}>
              <Route
                element={
                  <ListsProvider>
                    <AppLayout />
                  </ListsProvider>
                }
              >
                <Route index element={<HomePage />} />
                <Route path="/lists/:listId" element={<ListPage />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
