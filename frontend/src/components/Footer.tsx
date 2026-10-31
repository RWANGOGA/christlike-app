'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isAppRoute } from '@/lib/nav';

export default function Footer() {
  const pathname = usePathname();

  // Keep the app shell clean — the footer belongs to the marketing site only.
  if (isAppRoute(pathname)) return null;

  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-ink/10 bg-cream">
      <div className="max-w-7xl mx-auto px-6 py-12">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-8">
          <div className="max-w-sm">
            <p className="font-display text-xl text-ink">Christ-Like</p>
            <p className="text-sm text-ink/55 mt-2 leading-relaxed">
              A quiet place to read Scripture, listen to the Word, and grow in
              prayer alongside a family of believers.
            </p>
          </div>

          <nav className="flex flex-wrap gap-x-8 gap-y-3 text-sm font-medium">
            <Link href="/about" prefetch={false} className="text-ink/60 hover:text-ink transition">About</Link>
            <Link href="/features" prefetch={false} className="text-ink/60 hover:text-ink transition">Features</Link>
            <Link href="/jesus" prefetch={false} className="text-ink/60 hover:text-ink transition">Who is Jesus?</Link>
            <Link href="/contact" prefetch={false} className="text-ink/60 hover:text-ink transition">Contact</Link>
          </nav>
        </div>

        <div className="mt-10 pt-6 border-t border-ink/10 flex flex-col sm:flex-row items-center justify-between gap-2">
          <p className="text-xs text-ink/45">© {year} Christ-Like. All rights reserved.</p>
          <p className="text-xs text-ink/45">Helping believers grow closer to Christ.</p>
        </div>
      </div>
    </footer>
  );
}
