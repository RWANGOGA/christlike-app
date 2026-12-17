'use client';
/* Everything that happened for you: prayers, replies, approvals, reminders. */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, Trash2, Settings } from 'lucide-react';
import { api } from '@/lib/api';
import { PageShell, PageHeader, Card, EmptyState, Spinner, btn } from '@/components/ui';
import { KIND_ICON, timeAgo, type NotificationItem } from '@/components/NotificationBell';

type Filter = 'all' | 'unread';

export default function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [unread, setUnread] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');

  const load = useCallback(async (p: number, append = false) => {
    setLoading(true);
    try {
      const d = await api.get(`/api/notifications?page=${p}&page_size=30`);
      setItems((prev) => (append ? [...prev, ...d.items] : d.items));
      setTotal(d.total);
      setUnread(d.unread);
      setPage(p);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(1).catch(() => {}); }, [load]);

  const markAll = async () => {
    await api.post('/api/notifications/read', {});
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnread(0);
    window.dispatchEvent(new Event('notifications:changed'));
  };

  const clearRead = async () => {
    if (!confirm('Remove all notifications you have already read?')) return;
    await api.del('/api/notifications');
    await load(1);
  };

  const open = async (n: NotificationItem) => {
    if (!n.is_read) {
      api.post('/api/notifications/read', { ids: [n.id] }).catch(() => {});
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
      setUnread((u) => Math.max(0, u - 1));
      window.dispatchEvent(new Event('notifications:changed'));
    }
    if (n.link) window.location.href = n.link;
  };

  const shown = filter === 'unread' ? items.filter((n) => !n.is_read) : items;

  return (
    <PageShell width="md">
      <PageHeader
        eyebrow="Your Account"
        title="Notifications"
        subtitle="Prayers, replies and approvals, all in one place."
        actions={<Link href="/settings#notifications" className={btn('ghost', 'px-3 py-2')}><Settings className="w-4 h-4" /> Preferences</Link>}
      />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        {(['all', 'unread'] as Filter[]).map((f) => (
          <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition ${filter === f ? 'bg-ink text-cream border-ink' : 'bg-white border-ink/10 text-ink/60 hover:border-ink/25'}`}>
            {f === 'all' ? 'All' : `Unread${unread ? ` (${unread})` : ''}`}
          </button>
        ))}
        <div className="ml-auto flex gap-1">
          <button onClick={markAll} disabled={!unread} className={btn('ghost', 'px-3 py-1.5 text-xs')}><CheckCheck className="w-4 h-4" /> Mark all read</button>
          <button onClick={clearRead} disabled={items.every((n) => !n.is_read)} className={btn('ghost', 'px-3 py-1.5 text-xs')}><Trash2 className="w-4 h-4" /> Clear read</button>
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : shown.length === 0 ? (
        <EmptyState icon={Bell} title={filter === 'unread' ? "You're all caught up" : 'No notifications yet'}
          message="When someone prays for you, replies to you in chat, or your testimony is approved, you'll see it here." />
      ) : (
        <Card className="overflow-hidden divide-y divide-ink/5">
          {shown.map((n) => {
            const Icon = KIND_ICON[n.kind] || Bell;
            return (
              <button key={n.id} onClick={() => open(n)} className={`w-full text-left flex gap-3.5 px-4 md:px-5 py-4 transition hover:bg-cream ${n.is_read ? '' : 'bg-gold/[0.05]'}`}>
                <span className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${n.is_read ? 'bg-ink/5 text-ink/40' : 'bg-gold/15 text-gold-deep'}`}>
                  <Icon className="w-[18px] h-[18px]" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className={`block text-sm ${n.is_read ? 'text-ink/70' : 'text-ink font-medium'}`}>{n.title}</span>
                  {n.body && <span className="block text-sm text-ink/55 mt-0.5 line-clamp-2">{n.body}</span>}
                  <span className="block text-xs text-ink/40 mt-1">{timeAgo(n.created_at)}</span>
                </span>
                {!n.is_read && <span className="w-2 h-2 rounded-full bg-gold mt-2 flex-shrink-0" aria-label="unread" />}
              </button>
            );
          })}
        </Card>
      )}
      {items.length < total && (
        <div className="text-center mt-4">
          <button onClick={() => load(page + 1, true)} disabled={loading} className={btn('secondary', 'px-5 py-2.5')}>{loading ? 'Loading…' : 'Load older'}</button>
        </div>
      )}
    </PageShell>
  );
}
