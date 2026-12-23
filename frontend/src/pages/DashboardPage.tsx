import { AuthUser } from '../types';

interface DashboardPageProps {
  user: AuthUser;
}

export function DashboardPage({ user }: DashboardPageProps) {
  return (
    <div className="card bg-base-100 border border-base-300 shadow-sm">
      <div className="card-body">
        <h2 className="card-title text-xl">Welcome, {user.name}</h2>
        <p className="text-sm text-base-content/70">
          Use the menu to open your workspace. Dashboard widgets will be added once
          RFQs, quotes, and supplier views are in place.
        </p>
      </div>
    </div>
  );
}
