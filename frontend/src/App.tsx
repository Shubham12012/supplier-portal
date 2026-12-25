import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AUTH_EXPIRED_EVENT } from './api';
import { AppLayout } from './components/AppLayout';
import { AuthSession } from './types';

// Lazy-load every page so users only download the JS for routes they actually visit
// (e.g., suppliers never download SuppliersPage, PartsPage, or AuditLogsPage).
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const RfqsPage = lazy(() =>
  import('./pages/RfqsPage').then((m) => ({ default: m.RfqsPage })),
);
const RfqDetailPage = lazy(() =>
  import('./pages/RfqDetailPage').then((m) => ({ default: m.RfqDetailPage })),
);
const SuppliersPage = lazy(() =>
  import('./pages/SuppliersPage').then((m) => ({ default: m.SuppliersPage })),
);
const PartsPage = lazy(() =>
  import('./pages/PartsPage').then((m) => ({ default: m.PartsPage })),
);
const AuditLogsPage = lazy(() =>
  import('./pages/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })),
);

const STORAGE_KEY = 'supplier_portal_session';

function loadSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}

function PageLoader() {
  return (
    <div className="flex justify-center py-12">
      <span className="loading loading-spinner loading-md text-primary" />
    </div>
  );
}

export function App() {
  const [session, setSession] = useState<AuthSession | null>(loadSession);
  const [expiredMessage, setExpiredMessage] = useState('');
  const navigate = useNavigate();

  function handleLogin(nextSession: AuthSession) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
    setSession(nextSession);
    setExpiredMessage('');
    navigate('/dashboard', { replace: true });
  }

  function handleLogout() {
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
    setExpiredMessage('');
    navigate('/login', { replace: true });
  }

  // Automatically log out if any authenticated API returns 401
  useEffect(() => {
    function onAuthExpired() {
      localStorage.removeItem(STORAGE_KEY);
      setSession(null);
      setExpiredMessage('Your session expired. Please sign in again.');
      navigate('/login', { replace: true });
    }

    window.addEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
  }, [navigate]);

  if (!session) {
    return (
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route
            path="/login"
            element={<LoginPage onLogin={handleLogin} notice={expiredMessage} />}
          />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    );
  }

  const { role } = session.user;

  return (
    <AppLayout user={session.user} token={session.token} onLogout={handleLogout}>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/dashboard" element={<DashboardPage session={session} />} />
          <Route path="/rfqs" element={<RfqsPage session={session} />} />
          <Route path="/rfqs/:id" element={<RfqDetailPage session={session} />} />
          <Route
            path="/suppliers"
            element={
              role === 'buyer' || role === 'manager' ? (
                <SuppliersPage session={session} />
              ) : (
                <Navigate to="/dashboard" replace />
              )
            }
          />
          <Route
            path="/parts"
            element={
              role === 'buyer' || role === 'manager' ? (
                <PartsPage session={session} />
              ) : (
                <Navigate to="/dashboard" replace />
              )
            }
          />
          <Route
            path="/audit-logs"
            element={
              role === 'manager' ? (
                <AuditLogsPage session={session} />
              ) : (
                <Navigate to="/dashboard" replace />
              )
            }
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Suspense>
    </AppLayout>
  );
}
