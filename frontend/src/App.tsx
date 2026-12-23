import { useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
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

function PlaceholderCard({ text }: { text: string }) {
  return (
    <div className="card bg-base-100 border border-base-300 shadow-sm">
      <div className="card-body">
        <p className="text-sm text-base-content/70">{text}</p>
      </div>
    </div>
  );
}

export function App() {
  const [session, setSession] = useState<AuthSession | null>(loadSession);
  const navigate = useNavigate();

  function handleLogin(nextSession: AuthSession) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
    setSession(nextSession);
    navigate('/dashboard', { replace: true });
  }

  function handleLogout() {
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
    navigate('/login', { replace: true });
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage onLogin={handleLogin} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const { role } = session.user;

  return (
    <AppLayout user={session.user} onLogout={handleLogout}>
      <Routes>
        <Route path="/dashboard" element={<DashboardPage user={session.user} />} />
        <Route path="/rfqs" element={<PlaceholderCard text="RFQs page coming next." />} />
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
