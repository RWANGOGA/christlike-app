'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Home, BookOpen, Sun, Mic, Lightbulb, Heart, LogOut, Settings, FileText, Menu, X, MessageCircle,
  Music2, Sparkles, Highlighter, GraduationCap, CalendarCheck, Trophy, ShieldCheck,
} from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import NotificationBell from './NotificationBell';

type Item = { href: string; label: string; icon: React.ElementType };

const SECTIONS: { title: string; items: Item[] }[] = [
  {
    title: 'Today',
    items: [
      { href: '/dashboard', label: 'Home', icon: Home },
      { href: '/plans', label: 'Reading Plans', icon: CalendarCheck },
      { href: '/devotions', label: 'Daily Devotions', icon: Sun },
    ],
  },
  {
    title: 'Scripture',
    items: [
      { href: '/bible', label: 'Read Bible', icon: BookOpen },
      { href: '/highlights', label: 'My Highlights', icon: Highlighter },
      { href: '/lessons', label: 'My Lessons', icon: GraduationCap },
      { href: '/notes', label: 'My Notes', icon: FileText },
    ],
  },
  {
    title: 'Community',
    items: [
      { href: '/prayer', label: 'Prayer Wall', icon: Heart },
      { href: '/chat', label: 'Community Chat', icon: MessageCircle },
      { href: '/testimonies', label: 'Testimonies', icon: Sparkles },
      { href: '/music', label: 'Worship Music', icon: Music2 },
      { href: '/leaderboard', label: 'Leaderboard', icon: Trophy },
    ],
  },
  {
    title: 'Learn',
    items: [
      { href: '/sermons', label: 'Sermon Series', icon: Mic },
      { href: '/facts', label: 'Facts for Faith', icon: Lightbulb },
    ],
  },
];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const onAdmin = useCallback((v: boolean) => setIsAdmin(v), []);
  // set while an admin is viewing the app as another member
  const [viewingAs, setViewingAs] = useState(false);
  useEffect(() => { setViewingAs(!!localStorage.getItem('adminToken')); }, []);
  const returnToAdmin = () => {
    const own = localStorage.getItem('adminToken');
    localStorage.removeItem('adminToken');
    if (own) localStorage.setItem('token', own);
    window.location.href = '/admin';
  };

  // a section page (e.g. /sermons/3, /plans/gospels-30) keeps its menu item lit
  const isActive = (href: string) => pathname === href || (href !== '/dashboard' && !!pathname?.startsWith(`${href}/`));

  const handleLogout = () => {
    localStorage.removeItem('adminToken');
    api.logout();
    router.push('/');
  };
  const close = () => setIsOpen(false);

  const linkCls = (active: boolean) =>
    `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
      active ? 'bg-gold/12 text-gold-deep' : 'text-ink/60 hover:bg-ink/5 hover:text-ink'
    }`;

  return (
    <>
      {viewingAs && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 md:left-[calc(50%+8rem)] z-[60] flex items-center gap-3 bg-amber-500 text-night text-sm font-medium pl-4 pr-1.5 py-1.5 rounded-full shadow-lg">
          Viewing as another member
          <button onClick={returnToAdmin} className="px-3 py-1 rounded-full bg-night text-cream text-xs">Return to admin</button>
        </div>
      )}
      {/* Mobile top bar */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-14 bg-parchment/95 backdrop-blur border-b border-ink/[0.06] flex items-center justify-between px-3 z-40">
        <button onClick={() => setIsOpen(!isOpen)} className="text-ink p-2" aria-label="Toggle menu" aria-expanded={isOpen}>
          {isOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
        <Link href="/dashboard" prefetch={false} className="font-display text-lg text-ink tracking-wide">CHRIST-LIKE</Link>
        <NotificationBell onAdmin={onAdmin} align="right" />
      </div>

      {isOpen && <div className="md:hidden fixed inset-0 bg-black/50 z-40" onClick={close} />}

      <aside
        className={`w-64 bg-cream border-r border-ink/[0.06] h-screen fixed left-0 top-0 flex flex-col z-50 transition-transform duration-300 ease-in-out
          ${isOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`}
      >
        <div className="hidden md:flex items-start justify-between p-5 pb-4 border-b border-ink/[0.06]">
          <div>
            <Link href="/dashboard" prefetch={false} className="font-display text-xl text-ink tracking-wide hover:text-gold-deep transition">
              CHRIST-LIKE
            </Link>
            <p className="text-xs text-ink/40 mt-0.5">Discipleship Platform</p>
          </div>
          <NotificationBell onAdmin={onAdmin} />
        </div>
        <div className="md:hidden h-14" />

        <nav className="flex-1 px-3 py-3 overflow-y-auto" aria-label="Main">
          {SECTIONS.map((section) => (
            <div key={section.title} className="mb-3">
              <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink/35">{section.title}</p>
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  return (
                    <Link key={item.href} href={item.href} onClick={close} prefetch={false} className={linkCls(active)} aria-current={active ? 'page' : undefined}>
                      <Icon className="w-[18px] h-[18px]" strokeWidth={1.6} />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-ink/[0.06] space-y-0.5">
          {isAdmin && (
            <Link href="/admin" onClick={close} prefetch={false} className={linkCls(isActive('/admin'))}>
              <ShieldCheck className="w-[18px] h-[18px]" strokeWidth={1.6} /> Admin
            </Link>
          )}
          <Link href="/settings" onClick={close} prefetch={false} className={linkCls(isActive('/settings'))}>
            <Settings className="w-[18px] h-[18px]" strokeWidth={1.6} /> Account Settings
          </Link>
          <button onClick={handleLogout} className={`w-full ${linkCls(false)}`}>
            <LogOut className="w-[18px] h-[18px]" strokeWidth={1.6} /> Sign Out
          </button>
        </div>
      </aside>
    </>
  );
}
