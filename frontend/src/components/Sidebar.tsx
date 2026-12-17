'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Home, BookOpen, Sun, Mic, Lightbulb, Heart, LogOut, Settings, FileText, Menu, X, MessageCircle, Music2, Sparkles, Highlighter, GraduationCap } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { api } from '@/lib/api';

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);

  const navItems = [
    { href: '/dashboard', label: 'Dashboard', icon: Home },
    { href: '/bible', label: 'Read Bible', icon: BookOpen },
    { href: '/devotions', label: 'Daily Devotions', icon: Sun },
    { href: '/sermons', label: 'Sermon Series', icon: Mic },
    { href: '/music', label: 'Worship Music', icon: Music2 },
    { href: '/testimonies', label: 'Testimonies', icon: Sparkles },
    { href: '/facts', label: 'Facts for Faith', icon: Lightbulb },
    { href: '/prayer', label: 'Prayer Wall', icon: Heart },
    { href: '/highlights', label: 'My Highlights', icon: Highlighter },
    { href: '/lessons', label: 'My Lessons', icon: GraduationCap },
    { href: '/notes', label: 'My Notes', icon: FileText },
    { href: '/leaderboard', label: 'Leaderboard', icon: Heart },
    { href: '/chat', label: 'Community Chat', icon: MessageCircle },
  ];

  const handleLogout = () => {
    api.logout();
    router.push('/');
  };

  const handleNavClick = () => setIsOpen(false);

  return (
    <>
      {/* Mobile top bar with hamburger toggle */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-14 bg-parchment border-b border-ink/[0.06] flex items-center justify-between px-4 z-40">
        <Link
          href="/?view=home"
          prefetch={false}
          className="font-display text-lg text-ink tracking-wide"
        >
          CHRIST-LIKE
        </Link>
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="text-ink p-2"
          aria-label="Toggle menu"
        >
          {isOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Backdrop overlay when open on mobile */}
      {isOpen && (
        <div
          className="md:hidden fixed inset-0 bg-black/50 z-40"
          onClick={() => setIsOpen(false)}
        />
      )}

      {/* Sidebar itself */}
      <aside
        className={`w-64 bg-cream border-r border-ink/[0.06] h-screen fixed left-0 top-0 flex flex-col z-50 transition-transform duration-300 ease-in-out
          ${isOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`}
      >
        {/* Logo (hidden on mobile since top bar already shows it) */}
        <div className="hidden md:block p-6 border-b border-ink/[0.06]">
          <Link
            href="/?view=home"
            prefetch={false}
            className="font-display text-xl text-ink tracking-wide hover:text-gold transition"
          >
            CHRIST-LIKE
          </Link>
          <p className="text-xs text-ink/40 mt-1">Discipleship Platform</p>
        </div>

        {/* Spacer to push nav below mobile top bar */}
        <div className="md:hidden h-14" />

        {/* Navigation */}
        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={handleNavClick}
                prefetch={false}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-gold/10 text-gold-deep'
                    : 'text-ink/60 hover:bg-ink/5 hover:text-ink'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={1.5} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Footer / Home, Settings & Logout */}
        <div className="p-4 border-t border-ink/[0.06] space-y-1">
        <Link
          href="/?view=home"
          onClick={handleNavClick}
          prefetch={false}
          className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-ink/60 hover:bg-ink/5 hover:text-ink transition-colors"
        >
            <Home className="w-5 h-5" strokeWidth={1.5} /> Back to Home
          </Link>

          <Link
            href="/settings"
            onClick={handleNavClick}
            prefetch={false}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              pathname === '/settings'
                ? 'bg-gold/10 text-gold-deep'
                : 'text-ink/60 hover:bg-ink/5 hover:text-ink'
            }`}
          >
            <Settings className="w-5 h-5" strokeWidth={1.5} /> Account Settings
          </Link>

          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-ink/60 hover:bg-ink/5 hover:text-ink transition-colors"
          >
            <LogOut className="w-5 h-5" strokeWidth={1.5} /> Sign Out
          </button>
        </div>
      </aside>
    </>
  );
}