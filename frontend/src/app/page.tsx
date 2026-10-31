'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import {
  BookOpen, Heart, Users, Sun, Headphones, Video, FileText,
  MessageCircle, Sparkles, Music2, ArrowRight,
} from 'lucide-react';
import AuthModal from '@/components/AuthModal';

const FEATURES = [
  { icon: BookOpen, title: 'Bible Reader', tone: 'text-gold bg-gold/12', body: 'All 66 books, ready when you are. Move from book to chapter with ease, highlight the verses that meet you, and let the Word stay close.' },
  { icon: Headphones, title: 'Audio Bible', tone: 'text-emerald-600 bg-emerald-50', body: 'Hear Scripture spoken over you — in the car, on a walk, in the stillness before sleep. Narrated chapters with a seamless text fallback.' },
  { icon: Sun, title: 'Daily Devotions', tone: 'text-gold bg-gold/12', body: 'Meet Him first, before the day gets loud. A few honest minutes each morning to anchor your heart in what is true.' },
  { icon: Video, title: 'Sermon Library', tone: 'text-emerald-600 bg-emerald-50', body: 'Sit under teaching that goes deep, not just wide. Watch series from your church, streamed or uploaded, all in one place.' },
  { icon: MessageCircle, title: 'Prayer Wall', tone: 'text-gold bg-gold/12', body: 'You were never meant to carry it alone. Share what weighs on your heart, pray with others, and mark answered prayers as testimony.' },
  { icon: Music2, title: 'Worship Music', tone: 'text-emerald-600 bg-emerald-50', body: 'Build a playlist of hymns and worship sets from your community, and keep a persistent player running while you explore.' },
];

const BELIEFS = [
  { n: '1', title: 'Scripture', body: 'We believe Holy Scripture is God-breathed and unfailing — a wellspring of wisdom, guidance, and revelation for every soul who comes thirsty.', verse: '“All Scripture is God-breathed…” — 2 Timothy 3:16' },
  { n: '2', title: 'The Historic Creeds', body: 'Anchored in the faith handed down, we stand with believers across every generation, holding fast to the ancient creeds.', verse: '“…that Christ died for our sins in accordance with the Scriptures.” — 1 Corinthians 15:3' },
  { n: '3', title: 'One Body, Many Sources', body: 'Inspired by C.S. Lewis’s “Mere Christianity,” we celebrate the wide, beautiful family of the Church. Every believer walking toward Christ is welcome here.', verse: '“There is one body and one Spirit…” — Ephesians 4:4-5' },
  { n: '4', title: 'Guided by the Spirit', body: 'Every devotional, reading plan, and word on Christ-Like is crafted with reverence — never straying from the authority of Scripture.', verse: '“Your word is a lamp to my feet…” — Psalm 119:105' },
];

export default function Landing() {
  const [checking, setChecking] = useState(true);
  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const router = useRouter();

  const open = (mode: 'login' | 'register') => {
    setAuthMode(mode);
    setShowAuth(true);
  };

  // Modal deep-links from the global Header (?modal=login|register)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const modal = params.get('modal');
    if (modal === 'login' || modal === 'register') {
      setAuthMode(modal);
      setShowAuth(true);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const checkAuth = async () => {
      // Explicit "Back to Home" click should show the landing even when logged in.
      if (new URLSearchParams(window.location.search).get('view') === 'home') {
        window.history.replaceState({}, document.title, window.location.pathname);
        setChecking(false);
        return;
      }
      try {
        const user = await api.get('/users/me');
        router.replace(user.is_admin ? '/admin' : '/dashboard');
      } catch {
        setChecking(false);
      }
    };
    checkAuth();
  }, [router]);

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-parchment">
        <div className="w-8 h-8 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="bg-parchment text-ink">
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="relative overflow-hidden pt-32 pb-20 sm:pt-40 sm:pb-28">
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-cream via-parchment to-parchment" />
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 -z-10 w-[42rem] max-w-full h-[42rem] rounded-full bg-gold/10 blur-3xl" />

        <div className="relative max-w-3xl mx-auto px-6 text-center">
          <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-gold/15 border border-gold/30 text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-deep mb-6">
            <Heart className="w-3.5 h-3.5" fill="currentColor" /> Come As You Are
          </span>

          <h1 className="font-display text-4xl sm:text-6xl leading-[1.1] text-ink mb-6">
            Let His Word dwell in you
            <span className="block text-gold-deep italic pt-1">richly.</span>
          </h1>

          <p className="text-ink/60 text-base sm:text-lg leading-relaxed max-w-xl mx-auto mb-10">
            For the weary heart and the searching soul — this is your quiet place.
            Scripture to read, voices to carry you, and a family of believers holding
            you up in prayer.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-14">
            <button
              onClick={() => open('register')}
              className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-ink text-cream font-semibold hover:bg-night transition shadow-sm"
            >
              Begin Your Walk — It’s Free
            </button>
            <button
              onClick={() => open('login')}
              className="w-full sm:w-auto px-8 py-3.5 rounded-xl border border-ink/15 text-ink font-medium hover:bg-ink/5 transition"
            >
              Welcome Back
            </button>
          </div>

          <dl className="grid grid-cols-3 gap-4 pt-8 border-t border-ink/10 max-w-lg mx-auto">
            {[['66', 'Books of Scripture'], ['Audio', '& Text'], ['100%', 'Free, Always']].map(([v, l]) => (
              <div key={l}>
                <dd className="font-display text-2xl sm:text-3xl text-ink">{v}</dd>
                <dt className="text-xs sm:text-sm text-ink/50 mt-1">{l}</dt>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ── Listening ────────────────────────────────────────── */}
      <section className="bg-ink py-20 sm:py-24">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-14">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold mb-3">Audio First</p>
            <h2 className="font-display text-3xl sm:text-4xl text-cream max-w-2xl mx-auto">
              Discover the power of listening to the Bible
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              { icon: Headphones, t: 'Hear God’s Word come alive', b: 'Not just reading the words, but hearing them read over you — the way Scripture was meant to be received.' },
              { icon: Sun, t: 'Ordinary moments, divine encounters', b: 'Turn your commute, workout, or chores into time where the Word settles deep rather than passing by.' },
              { icon: Sparkles, t: 'Build the habit you’ve wanted', b: 'A consistent Scripture rhythm that takes root and lasts — one chapter, one listen at a time.' },
            ].map(({ icon: Icon, t, b }) => (
              <div key={t} className="bg-white/5 border border-white/10 rounded-2xl p-8">
                <div className="w-11 h-11 rounded-xl bg-gold/15 flex items-center justify-center mb-5">
                  <Icon className="w-5 h-5 text-gold" strokeWidth={1.75} />
                </div>
                <h3 className="font-display text-lg text-cream mb-2.5">{t}</h3>
                <p className="text-cream/60 text-sm leading-relaxed">{b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Formation ────────────────────────────────────────── */}
      <section className="py-20 sm:py-28">
        <div className="max-w-6xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div className="order-2 lg:order-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-deep mb-3">Deep Formation</p>
            <h2 className="font-display text-3xl sm:text-4xl leading-tight text-ink mb-6">
              Formed by Scripture,<br />
              <span className="text-gold-deep italic">transformed</span> by truth
            </h2>
            <p className="text-ink/60 leading-relaxed mb-5">
              Long before it was read silently from a page, the Word was spoken aloud,
              heard in the gathered assembly, carried in the heart. Christ-Like helps you
              reclaim that ancient rhythm — Scripture not just studied, but lived in.
            </p>
            <p className="text-ink/60 leading-relaxed mb-8">
              On your commute. In the quiet before dawn. In the middle of an ordinary
              Tuesday. Let His Word become the steady voice that shapes your heart from
              the inside out.
            </p>
            <div className="flex flex-wrap gap-3">
              {[{ icon: Headphones, l: 'Audio First' }, { icon: Sun, l: 'Daily Rhythm' }, { icon: Heart, l: 'Heart-Focused' }].map(({ icon: Icon, l }) => (
                <span key={l} className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-ink/10 text-sm">
                  <Icon className="w-4 h-4 text-gold" /> {l}
                </span>
              ))}
            </div>
          </div>

          <div className="order-1 lg:order-2">
            <div className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-ink to-night aspect-[4/5] shadow-xl">
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-center px-8">
                  <BookOpen className="w-12 h-12 text-gold mx-auto mb-4" strokeWidth={1.25} />
                  <p className="font-display text-2xl text-cream leading-snug">“Your word is a lamp to my feet and a light to my path.”</p>
                  <p className="text-cream/50 text-sm mt-3">Psalm 119:105</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Features ─────────────────────────────────────────── */}
      <section className="py-20 bg-cream border-y border-ink/5">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-14">
            <h2 className="font-display text-3xl sm:text-4xl text-ink mb-4">
              Everything your soul needs to draw near
            </h2>
            <p className="text-ink/55 max-w-2xl mx-auto">
              Simple tools held together by one purpose — to bring you closer to the
              Father, and to walk that road alongside others who love Him too.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {FEATURES.map(({ icon: Icon, title, body, tone }) => (
              <div key={title} className="bg-white rounded-2xl border border-ink/8 shadow-sm p-7 hover:shadow-md transition">
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center mb-5 ${tone}`}>
                  <Icon className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <h3 className="font-display text-lg text-ink mb-2">{title}</h3>
                <p className="text-ink/55 text-sm leading-relaxed">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── For the Church ───────────────────────────────────── */}
      <section className="py-20 sm:py-28">
        <div className="max-w-6xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div className="rounded-2xl bg-gradient-to-br from-gold/15 to-emerald-50 border border-ink/8 p-10 text-center">
            <Users className="w-10 h-10 text-gold-deep mx-auto mb-4" strokeWidth={1.5} />
            <p className="font-display text-2xl text-ink leading-snug">
              One place for your whole congregation to gather around His Word — together.
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-deep mb-3">For Your Church Family</p>
            <h2 className="font-display text-3xl sm:text-4xl text-ink mb-6">
              Move His truth from their head to their heart
            </h2>
            <p className="text-ink/60 leading-relaxed mb-8">
              Christ-Like gives your church a simple way to keep Scripture close to your
              people all week long — not just on Sunday morning, but in the everyday
              rhythm of their lives.
            </p>
            <ul className="space-y-4">
              {[
                { icon: Headphones, t: 'Audio & text resources', b: 'Listening and reading, so Scripture fits into however they live their day.' },
                { icon: Users, t: 'Congregation-wide access', b: 'One place for your whole church family to walk together.' },
                { icon: FileText, t: 'Daily devotionals', b: 'Curated content that helps members build habits lasting beyond Sunday.' },
              ].map(({ icon: Icon, t, b }) => (
                <li key={t} className="flex items-start gap-4">
                  <div className="w-9 h-9 rounded-lg bg-gold/12 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Icon className="w-4 h-4 text-gold-deep" />
                  </div>
                  <div>
                    <h4 className="font-medium text-ink">{t}</h4>
                    <p className="text-ink/55 text-sm mt-0.5">{b}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ── Beliefs ──────────────────────────────────────────── */}
      <section className="py-20 bg-cream border-y border-ink/5">
        <div className="max-w-4xl mx-auto px-6">
          <div className="text-center mb-14">
            <h2 className="font-display text-3xl sm:text-4xl text-ink mb-4">What we stand on</h2>
            <p className="text-ink/55 max-w-2xl mx-auto">
              Every part of Christ-Like is built on convictions we won’t move from —
              here is the ground beneath our feet.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {BELIEFS.map((b) => (
              <div key={b.n} className="bg-white rounded-2xl border border-ink/8 shadow-sm p-7">
                <span className="font-display text-3xl text-gold/40 leading-none">{b.n}</span>
                <h3 className="font-display text-lg text-ink mt-3 mb-2">{b.title}</h3>
                <p className="text-ink/60 text-sm leading-relaxed">{b.body}</p>
                <p className="text-ink/40 text-xs mt-4 italic">{b.verse}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ──────────────────────────────────────────────── */}
      <section className="py-24">
        <div className="max-w-3xl mx-auto px-6 text-center">
          <h2 className="font-display text-3xl sm:text-4xl text-ink mb-4">
            He is near to the brokenhearted.
          </h2>
          <p className="text-ink/55 text-lg mb-9 max-w-xl mx-auto">
            Wherever you are tonight, whatever you’re carrying — come and see.
            Christ-Like is free, and it always will be.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => open('register')}
              className="w-full sm:w-auto px-9 py-4 rounded-xl bg-ink text-cream font-semibold hover:bg-night transition inline-flex items-center justify-center gap-2"
            >
              Come Home <ArrowRight className="w-4 h-4" />
            </button>
            <Link href="/about" prefetch={false} className="w-full sm:w-auto px-9 py-4 rounded-xl border border-ink/15 text-ink font-medium hover:bg-ink/5 transition text-center">
              Read our story
            </Link>
          </div>
        </div>
      </section>

      {showAuth && (
        <AuthModal
          initialMode={authMode}
          onSuccess={() => setShowAuth(false)}
          onClose={() => setShowAuth(false)}
        />
      )}
    </div>
  );
}
