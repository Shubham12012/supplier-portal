import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { apiFetch } from '../api';
import { connectSocket } from '../socket';

interface NotificationItem {
  _id: string;
  title: string;
  message: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

interface NotificationBellProps {
  token: string;
}

export function NotificationBell({ token }: NotificationBellProps) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Initial fetch
  useEffect(() => {
    apiFetch('/api/notifications', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.notifications)) {
          setItems(data.notifications);
          setUnreadCount(Number(data.unreadCount ?? 0));
        }
      })
      .catch(() => {
        // Non-blocking bell
      });
  }, [token]);

  // Live updates over WebSocket
  useEffect(() => {
    const socket = connectSocket(token);
    function handleNew(doc: NotificationItem) {
      setItems((prev) => [doc, ...prev].slice(0, 20));
      setUnreadCount((count) => count + 1);
    }

    socket.on('notification:new', handleNew);
    return () => {
      socket.off('notification:new', handleNew);
    };
  }, [token]);

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [open]);

  async function handleMarkAllRead() {
    const res = await apiFetch('/api/notifications/read-all', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      setItems((prev) => prev.map((item) => ({ ...item, read: true })));
      setUnreadCount(0);
    }
  }

  function handleItemClick(item: NotificationItem) {
    setOpen(false);
    if (item.link) {
      navigate(item.link);
    }
  }

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        aria-label="Notifications"
        className="btn btn-ghost btn-sm btn-square relative"
        onClick={() => setOpen((o) => !o)}
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="badge badge-error badge-xs absolute -top-0.5 -right-0.5 text-[10px] min-w-4 h-4 px-1">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 bg-base-100 border border-base-300 rounded-lg shadow-lg z-30 overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-base-200 bg-slate-50">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Notifications
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                className="btn btn-xs btn-ghost gap-1 text-primary font-normal"
                onClick={handleMarkAllRead}
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-base-200">
            {items.length === 0 ? (
              <p className="text-xs text-base-content/60 text-center py-8">
                No notifications yet.
              </p>
            ) : (
              items.map((item) => (
                <button
                  key={item._id}
                  type="button"
                  onClick={() => handleItemClick(item)}
                  className={`w-full text-left px-3 py-2.5 hover:bg-slate-50 transition-colors ${
                    !item.read ? 'bg-primary/5 border-l-2 border-primary' : ''
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-800">{item.title}</p>
                  <p className="text-xs text-base-content/70 mt-0.5">{item.message}</p>
                  <p className="text-[10px] text-base-content/50 mt-1">
                    {new Date(item.createdAt).toLocaleString()}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
