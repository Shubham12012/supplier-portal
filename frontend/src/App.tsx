import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AUTH_EXPIRED_EVENT } from './api';
import { AppLayout } from './components/AppLayout';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { PartsPage } from './pages/PartsPage';
import { RfqDetailPage } from './pages/RfqDetailPage';
import { RfqsPage } from './pages/RfqsPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { AuthSession } from './types';

const STORAGE_KEY = 'supplier_portal_session';

function loadSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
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
      <Routes>
        <Route
          path="/login"
          element={<LoginPage onLogin={handleLogin} notice={expiredMessage} />}
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const { role } = session.user;

  return (
    <AppLayout user={session.user} token={session.token} onLogout={handleLogout}>
      <Routes>
        <Route path="/dashboard" element={<DashboardPage user={session.user} />} />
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
    </AppLayout>
  );
}
