import { ReactNode, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Box,
  Building2,
  ClipboardList,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
} from 'lucide-react';
import { connectSocket, disconnectSocket } from '../socket';
import { AuthUser, UserRole } from '../types';
import { ConfirmModal } from './ConfirmModal';
import { NotificationBell } from './NotificationBell';
import { SimulatedClockWidget } from './SimulatedClockWidget';

interface NavItem {
  path: string;
  label: string;
  icon: ReactNode;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    path: '/dashboard',
    label: 'Dashboard',
    icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
    roles: ['buyer', 'manager', 'supplier'],
  },
  {
    path: '/rfqs',
    label: 'RFQs',
    icon: <FileText className="w-4 h-4 shrink-0" />,
    roles: ['buyer', 'manager', 'supplier'],
  },
  {
    path: '/suppliers',
    label: 'Suppliers',
    icon: <Building2 className="w-4 h-4 shrink-0" />,
    roles: ['buyer', 'manager'],
  },
  {
    path: '/parts',
    label: 'Parts',
    icon: <Box className="w-4 h-4 shrink-0" />,
    roles: ['buyer', 'manager'],
  },
  {
    path: '/audit-logs',
    label: 'Audit Logs',
    icon: <ClipboardList className="w-4 h-4 shrink-0" />,
    roles: ['manager'],
  },
];

interface AppLayoutProps {
  user: AuthUser;
  token: string;
  onLogout: () => void;
  children: ReactNode;
}

export function AppLayout({ user, token, onLogout, children }: AppLayoutProps) {
  const location = useLocation();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  useEffect(() => {
    connectSocket(token);
    return () => {
      disconnectSocket();
    };
  }, [token]);
  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  // Match nested routes too (e.g. /rfqs/123 -> "RFQs")
  const currentTitle =
    NAV_ITEMS.find((item) => location.pathname.startsWith(item.path))?.label ??
    'Dashboard';

  // First letter of up to two words for the avatar circle
  const initials = user.name
    .split(' ')
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  // Close the mobile drawer after picking a page
  function closeDrawer() {
    const toggle = document.getElementById('app-drawer') as HTMLInputElement | null;
    if (toggle) {
      toggle.checked = false;
    }
  }

  return (
    <div className="drawer lg:drawer-open min-h-screen bg-slate-50">
      <input id="app-drawer" type="checkbox" className="drawer-toggle" />

      {/* Main content area */}
      <div className="drawer-content flex flex-col min-w-0">
        <header className="navbar bg-base-100 border-b border-base-300 px-4 lg:px-6 min-h-14 sticky top-0 z-10 justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <label
              htmlFor="app-drawer"
              aria-label="Open navigation menu"
              className="btn btn-square btn-ghost btn-sm lg:hidden"
            >
              <Menu className="w-5 h-5" />
            </label>
            <h1 className="text-lg font-semibold whitespace-nowrap truncate">
              {currentTitle}
            </h1>
          </div>

          <NotificationBell token={token} />
        </header>

        <main className="flex-1 p-4 lg:p-6 w-full">
          {children}
        </main>
      </div>

      {/* Fixed sidebar on desktop, slide-out drawer on mobile/tablet */}
      <aside className="drawer-side z-20">
        <label
          htmlFor="app-drawer"
          aria-label="Close navigation menu"
          className="drawer-overlay"
        />

        <div className="w-64 min-h-full bg-base-100 border-r border-base-300 flex flex-col">
          {/* Brand header */}
          <div className="h-14 px-5 flex items-center border-b border-base-300">
            <span className="text-base font-bold tracking-tight whitespace-nowrap">
              Supplier Portal
            </span>
          </div>

          {/* Navigation links */}
          <nav className="flex-1 p-3">
            <ul className="menu w-full gap-1 p-0">
              {visibleItems.map((item) => (
                <li key={item.path}>
                  <NavLink
                    to={item.path}
                    onClick={closeDrawer}
                    className={({ isActive }) =>
                      `flex items-center gap-3 ${isActive ? 'active font-medium' : ''}`
                    }
                  >
                    {item.icon}
                    <span className="whitespace-nowrap">{item.label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          {/* Simulated clock helper (buyer & manager only) */}
          {(user.role === 'buyer' || user.role === 'manager') && (
            <SimulatedClockWidget token={token} />
          )}

          {/* Signed-in user + Logout pinned at bottom */}
          <div className="p-3 border-t border-base-300">
            <div className="flex items-center gap-3 px-2 py-2">
              <div className="avatar placeholder shrink-0">
                <div className="bg-primary text-primary-content rounded-full w-9 text-xs font-semibold flex justify-center items-center">
                  <span>{initials}</span>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">{user.name}</p>
                <p className="text-xs text-base-content/60 capitalize truncate">
                  {user.role}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm w-full justify-start gap-2 mt-1 text-base-content/80"
              onClick={() => setLogoutConfirmOpen(true)}
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      <ConfirmModal
        open={logoutConfirmOpen}
        title="Log out?"
        message="You will need to sign in again to access the portal."
        confirmLabel="Logout"
        confirmClass="btn-error"
        onConfirm={() => {
          setLogoutConfirmOpen(false);
          onLogout();
        }}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </div>
  );
}
