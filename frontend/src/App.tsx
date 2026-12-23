import { useState } from 'react';
import { LoginPage } from './pages/LoginPage';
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

  function handleLogin(nextSession: AuthSession) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
    setSession(nextSession);
  }

  function handleLogout() {
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
  }

  if (!session) {
    return <LoginPage onLogin={handleLogin} />;
  }

  return (
    <div className="min-h-screen bg-base-200">
      <header className="navbar bg-base-100 border-b border-base-300 px-6">
        <div className="flex-1">
          <span className="text-lg font-semibold">Supplier Portal</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm">{session.user.name}</span>
          <span className="badge badge-primary badge-outline capitalize">
            {session.user.role}
          </span>
          <button className="btn btn-sm btn-ghost" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-6">
        <div className="card bg-base-100 border border-base-300 shadow-sm">
          <div className="card-body">
            <h1 className="card-title">Welcome, {session.user.name}</h1>
            <p className="text-sm text-base-content/70">
              Signed in as <strong>{session.user.email}</strong> ({session.user.role}).
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
