import { FormEvent, useState } from 'react';
import { AuthSession } from '../types';

interface LoginPageProps {
  onLogin: (session: AuthSession) => void;
  notice?: string;
}

const DEMO_ACCOUNTS = [
  { label: 'Buyer', email: 'buyer@portal.example' },
  { label: 'Manager', email: 'manager@portal.example' },
  { label: 'Supplier (Candidate)', email: 'supplier.candidate@apex.example' },
  { label: 'Supplier (Approved)', email: 'supplier.approved@kuroda.example' },
  { label: 'Supplier (Active)', email: 'supplier.active@bharat.example' },
  { label: 'Supplier (Blocked)', email: 'supplier.blocked@nordic.example' },
];

export function LoginPage({ onLogin, notice }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Login failed');
        return;
      }

      onLogin({ token: data.token, user: data.user });
    } catch {
      setError('Cannot reach the server. Is the backend running on port 4000?');
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(demoEmail: string) {
    setEmail(demoEmail);
    setPassword('Password123!');
    setError('');
  }

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="card bg-base-100 shadow-sm border border-base-300 w-full max-w-md">
        <div className="card-body gap-4">
          <div>
            <h1 className="card-title text-2xl">Supplier Portal</h1>
            <p className="text-sm text-base-content/70">Sign in to continue</p>
          </div>

          {notice && !error && (
            <div role="alert" className="alert alert-warning text-sm py-2">
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div role="alert" className="alert alert-error text-sm py-2">
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <label className="form-control w-full">
              <div className="label pb-1">
                <span className="label-text text-sm font-medium">Email</span>
              </div>
              <input
                type="email"
                className="input input-bordered w-full"
                placeholder="you@company.example"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>

            <label className="form-control w-full">
              <div className="label pb-1">
                <span className="label-text text-sm font-medium">Password</span>
              </div>
              <input
                type="password"
                className="input input-bordered w-full"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>

            <button
              type="submit"
              className="btn btn-primary w-full mt-2"
              disabled={loading}
            >
              {loading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <div className="divider text-xs text-base-content/50 my-1">
            Demo accounts (Password123!)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DEMO_ACCOUNTS.map((account) => (
              <button
                key={account.email}
                type="button"
                className="btn btn-xs btn-outline"
                onClick={() => fillDemo(account.email)}
              >
                {account.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
