'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import { isAppRoute } from '@/lib/nav';

const NAV_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/jesus', label: 'Who is Jesus?' },
  { href: '/about', label: 'About' },
  { href: '/features', label: 'Features' },
  { href: '/contact', label: 'Contact' },
];

export default function Header() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const pathname = usePathname();

  // The authenticated app renders its own Sidebar — never show this chrome there.
  if (isAppRoute(pathname)) return null;

  const openModal = (mode: 'login' | 'register') => {
    window.location.href = `/?modal=${mode}`;
    setIsMenuOpen(false);
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-cream/90 backdrop-blur-md border-b border-ink/10">
      <nav className="max-w-7xl mx-auto px-6 py-4">
        <div className="flex items-center justify-between">
          <Link href="/" prefetch={false} className="font-display text-2xl text-ink tracking-wide">
            Christ-Like
          </Link>

          {/* Desktop */}
          <div className="hidden md:flex items-center gap-7">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                prefetch={false}
                className={`text-sm font-medium transition ${
                  pathname === link.href ? 'text-gold-deep' : 'text-ink/60 hover:text-ink'
                }`}
              >
                {link.label}
              </Link>
            ))}

            <div className="flex items-center gap-3 ml-2 pl-6 border-l border-ink/10">
              <button
                onClick={() => openModal('login')}
                className="text-sm font-medium text-ink/70 hover:text-ink transition"
              >
                Sign In
              </button>
              <button
                onClick={() => openModal('register')}
                className="px-5 py-2.5 rounded-xl bg-ink text-cream text-sm font-medium hover:bg-night transition shadow-sm"
              >
                Sign Up
              </button>
            </div>
          </div>

          {/* Mobile toggle */}
          <button
            onClick={() => setIsMenuOpen((v) => !v)}
            className="md:hidden p-2 text-ink"
            aria-label="Toggle menu"
          >
            {isMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>

        {/* Mobile panel */}
        {isMenuOpen && (
          <div className="md:hidden mt-4 pb-2 border-t border-ink/10 pt-4">
            <div className="flex flex-col gap-1">
              {NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  prefetch={false}
                  onClick={() => setIsMenuOpen(false)}
                  className={`px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                    pathname === link.href ? 'bg-ink/5 text-gold-deep' : 'text-ink/70 hover:bg-ink/5'
                  }`}
                >
                  {link.label}
                </Link>
              ))}
            </div>
            <div className="flex flex-col gap-3 pt-4 mt-2 border-t border-ink/10">
              <button
                onClick={() => openModal('login')}
                className="text-center py-2.5 rounded-xl border border-ink/15 text-ink text-sm font-medium hover:bg-ink/5 transition"
              >
                Sign In
              </button>
              <button
                onClick={() => openModal('register')}
                className="px-5 py-3 rounded-xl bg-ink text-cream text-sm font-medium hover:bg-night transition"
              >
                Sign Up
              </button>
            </div>
          </div>
        )}
      </nav>
    </header>
  );
}
