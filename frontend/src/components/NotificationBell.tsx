'use client';
/* Bell with unread count + a panel of recent notifications. Polls quietly
   (every minute and when the tab regains focus); shows a desktop notification
   for something new while the app is open, if the person allowed it. */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, CheckCheck, Heart, MessageCircle, Sparkles, Trophy, BellRing } from 'lucide-react';
import { api } from '@/lib/api';
import { browserTimezone } from '@/lib/push';

export interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string | null;
}

export const KIND_ICON: Record<string, React.ElementType> = {
  prayed: Heart, prayer_answered: Sparkles, chat_reply: MessageCircle, approved: CheckCheck, plan_done: Trophy,
};

export function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function NotificationBell({ onAdmin, align = 'left' }: { onAdmin?: (isAdmin: boolean) => void; align?: 'left' | 'right' }) {
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const lastSeenId = useRef<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const poll = useCallback(async () => {
    if (typeof window === 'undefined' || !localStorage.getItem('token')) return;
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8002'}/api/notifications/unread-count`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      if (!res.ok) return;
      const data: { unread: number; latest: NotificationItem | null; is_admin: boolean } = await res.json();
      setUnread(data.unread);
      onAdmin?.(data.is_admin);
      const latest = data.latest;
      // pop a desktop notification for genuinely new items while the app is open
      if (latest && lastSeenId.current !== null && latest.id !== lastSeenId.current && document.visibilityState !== 'visible'
          && 'Notification' in window && Notification.permission === 'granted') {
        try { new Notification(latest.title, { body: latest.body || '', icon: '/icon-192.png', tag: `n${latest.id}` }); } catch { /* some browsers need the SW */ }
      }
      lastSeenId.current = latest?.id ?? 0;
    } catch { /* offline: try later */ }
  }, [onAdmin]);

  useEffect(() => {
    poll();
    const t = setInterval(poll, 60_000);
    const onFocus = () => poll();
    window.addEventListener('focus', onFocus);
    window.addEventListener('notifications:changed', onFocus);
    // tell the server our time zone once, so streaks and reminders use local days
    const tz = browserTimezone();
    if (tz && localStorage.getItem('token') && localStorage.getItem('tzSynced') !== tz) {
      api.patch('/api/notifications/preferences', { timezone: tz }).then(() => localStorage.setItem('tzSynced', tz)).catch(() => {});
    }
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); window.removeEventListener('notifications:changed', onFocus); };
  }, [poll]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next) {
      try {
        const data = await api.get('/api/notifications?page_size=8');
        setItems(data.items);
      } catch { setItems([]); }
    }
  };

  const openItem = async (n: NotificationItem) => {
    setOpen(false);
    if (!n.is_read) {
      setUnread((u) => Math.max(0, u - 1));
      api.post('/api/notifications/read', { ids: [n.id] }).catch(() => {});
    }
    if (n.link) router.push(n.link);
  };

  const markAll = async () => {
    await api.post('/api/notifications/read', {}).catch(() => {});
    setUnread(0);
    setItems((list) => list?.map((n) => ({ ...n, is_read: true })) ?? list);
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        onClick={toggle}
        className="relative p-2 rounded-full text-ink/60 hover:text-ink hover:bg-ink/5 transition"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
      >
        {unread ? <BellRing className="w-5 h-5" strokeWidth={1.75} /> : <Bell className="w-5 h-5" strokeWidth={1.75} />}
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gold text-night text-[10px] font-bold flex items-center justify-center ring-2 ring-cream">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          className={`absolute z-[60] mt-2 w-[min(22rem,calc(100vw-2rem))] ${align === 'right' ? 'right-0' : 'left-0'} bg-white rounded-2xl shadow-xl border border-ink/10 overflow-hidden`}
          role="dialog"
          aria-label="Notifications"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-ink/5">
            <p className="font-display text-base text-ink">Notifications</p>
            {unread > 0 && (
              <button onClick={markAll} className="text-xs font-medium text-gold-deep hover:underline">Mark all read</button>
            )}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {items === null ? (
              <p className="px-4 py-8 text-center text-sm text-ink/40">Loading…</p>
            ) : items.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <Bell className="w-8 h-8 text-ink/15 mx-auto mb-2" />
                <p className="text-sm text-ink/50">You&apos;re all caught up.</p>
                <p className="text-xs text-ink/40 mt-1">Prayer updates, replies and approvals show up here.</p>
              </div>
            ) : (
              items.map((n) => {
                const Icon = KIND_ICON[n.kind] || Bell;
                return (
                  <button
                    key={n.id}
                    onClick={() => openItem(n)}
                    className={`w-full text-left flex gap-3 px-4 py-3 border-b border-ink/5 last:border-0 hover:bg-parchment transition ${n.is_read ? '' : 'bg-gold/[0.06]'}`}
                  >
                    <span className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 ${n.is_read ? 'bg-ink/5 text-ink/40' : 'bg-gold/15 text-gold-deep'}`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm leading-snug ${n.is_read ? 'text-ink/70' : 'text-ink font-medium'}`}>{n.title}</span>
                      {n.body && <span className="block text-xs text-ink/50 mt-0.5 line-clamp-2">{n.body}</span>}
                      <span className="block text-[11px] text-ink/35 mt-1">{timeAgo(n.created_at)}</span>
                    </span>
                    {!n.is_read && <span className="w-2 h-2 rounded-full bg-gold mt-2 flex-shrink-0" aria-label="unread" />}
                  </button>
                );
              })
            )}
          </div>
          <Link href="/notifications" onClick={() => setOpen(false)} className="block text-center text-xs font-medium text-ink/60 hover:text-ink py-3 bg-parchment/60 border-t border-ink/5">
            See all notifications
          </Link>
        </div>
      )}
    </div>
  );
}
