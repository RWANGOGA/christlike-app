'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { BookOpen, TrendingUp, Target, Flame, Music2, Heart, Sparkles, ArrowRight, Sprout } from 'lucide-react';
import Sidebar from '@/components/Sidebar';

const STATUS_META: Record<string, { label: string; cls: string; bar: string }> = {
  completed:   { label: 'Completed',   cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', bar: 'bg-emerald-500' },
  in_progress: { label: 'In Progress', cls: 'bg-[#E3A857]/15 text-[#a06a1e] border-[#E3A857]/30', bar: 'bg-[#E3A857]' },
  not_started: { label: 'Not Started', cls: 'bg-[#23213A]/5 text-[#23213A]/50 border-[#23213A]/10', bar: 'bg-[#23213A]/20' },
};

const QUICK_ACTIONS = [
  { href: '/bible',       label: 'Read the Bible',  hint: 'Highlight & listen',   icon: BookOpen },
  { href: '/music',       label: 'Worship Music',   hint: 'Play & sing along',    icon: Music2 },
  { href: '/prayer',      label: 'Prayer Wall',     hint: 'Share & stand in faith', icon: Heart },
  { href: '/testimonies', label: 'Testimonies',     hint: 'See what God is doing', icon: Sparkles },
];

export default function Dashboard() {
  const [user, setUser] = useState<any>(null);
  const [progress, setProgress] = useState<any[]>([]);
  const [stats, setStats] = useState({ total_lessons: 0, total_categories: 0 });
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    const fetchData = async () => {
      try {
        const userData = await api.get('/users/me');
        setUser(userData);
        const progressData = await api.get('/users/me/progress');
        setProgress(progressData.items);
        const statsData = await api.get('/api/stats');
        setStats(statsData);

        try { await api.post('/users/me/activity', {}); } catch (e) {}
      } catch (error) {
        router.replace('/');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [router]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#FBF7EE]">
        <div className="w-8 h-8 border-2 border-[#23213A]/20 border-t-[#23213A] rounded-full animate-spin" />
      </div>
    );
  }

  const completed = progress.filter((p) => p.status === 'completed').length;
  const inProgress = progress.filter((p) => p.status === 'in_progress').length;

  return (
    <div className="flex bg-[#FBF7EE] min-h-screen">
      <Sidebar />
      <div className="flex-1 ml-0 md:ml-64 pt-20 md:pt-12 px-4 sm:px-8 pb-16 max-w-5xl mx-auto w-full">

        {/* ---------- Hero ---------- */}
        <header className="mb-10">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#E3A857] mb-2">
            Your discipleship journey
          </p>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <h1 className="font-display text-3xl md:text-4xl text-[#23213A] leading-tight">
              Welcome back,<br className="hidden sm:block" />
              <span className="text-[#E3A857]">{user?.username}</span>
            </h1>
            {user?.streak_count > 0 ? (
              <div className="inline-flex items-center gap-2.5 self-start sm:self-auto px-4 py-2 rounded-full bg-white border border-[#E3A857]/30 shadow-sm">
                <Flame className="w-4 h-4 text-[#E3A857]" fill="currentColor" />
                <span className="text-sm font-semibold text-[#23213A]">
                  {user.streak_count}-day streak
                </span>
                <span className="text-xs text-[#23213A]/45 hidden md:inline">— keep it burning</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 self-start sm:self-auto px-4 py-2 rounded-full bg-white border border-[#23213A]/10 text-sm text-[#23213A]/55">
                <Sprout className="w-4 h-4 text-[#E3A857]" strokeWidth={1.5} />
                Today is day one — start your streak
              </div>
            )}
          </div>
        </header>

        {/* ---------- Stat tiles ---------- */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 md:gap-6 mb-10">
          <div className="bg-white p-6 rounded-2xl border border-[#23213A]/8 shadow-sm">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl bg-[#E3A857]/12 flex items-center justify-center">
                <BookOpen className="w-5 h-5 text-[#E3A857]" strokeWidth={1.75} />
              </div>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#23213A]/45">Total Lessons</h3>
            </div>
            <p className="text-3xl font-semibold text-[#23213A] tabular-nums leading-none">{stats.total_lessons}</p>
            <p className="text-xs text-[#23213A]/40 mt-2">Across {stats.total_categories} categories</p>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-[#23213A]/8 shadow-sm">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center">
                <Target className="w-5 h-5 text-emerald-600" strokeWidth={1.75} />
              </div>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#23213A]/45">Completed</h3>
            </div>
            <p className="text-3xl font-semibold text-[#23213A] tabular-nums leading-none">{completed}</p>
            <p className="text-xs text-[#23213A]/40 mt-2">
              {completed > 0 ? 'Keep up the great work' : 'Your first finish awaits'}
            </p>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-[#23213A]/8 shadow-sm">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl bg-[#E3A857]/12 flex items-center justify-center">
                <TrendingUp className="w-5 h-5 text-[#E3A857]" strokeWidth={1.75} />
              </div>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#23213A]/45">In Progress</h3>
            </div>
            <p className="text-3xl font-semibold text-[#23213A] tabular-nums leading-none">{inProgress}</p>
            <p className="text-xs text-[#23213A]/40 mt-2">Lessons currently active</p>
          </div>
        </div>

        {/* ---------- Quick actions ---------- */}
        <section className="mb-10">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-xl text-[#23213A]">Continue growing</h2>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
            {QUICK_ACTIONS.map((a) => {
              const Icon = a.icon;
              return (
                <Link
                  key={a.href}
                  href={a.href}
                  prefetch={false}
                  className="group bg-white rounded-2xl border border-[#23213A]/8 shadow-sm p-5 flex flex-col gap-3 hover:border-[#E3A857]/50 hover:shadow-md transition"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#23213A] flex items-center justify-center group-hover:bg-[#E3A857] transition-colors">
                    <Icon className="w-5 h-5 text-[#FBF7EE]" strokeWidth={1.75} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#23213A]">{a.label}</p>
                    <p className="text-xs text-[#23213A]/45 mt-0.5">{a.hint}</p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#23213A]/20 group-hover:text-[#E3A857] group-hover:translate-x-1 mt-auto transition-all" />
                </Link>
              );
            })}
          </div>
        </section>

        {/* ---------- Journey ---------- */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-xl text-[#23213A]">Your Journey</h2>
            <span className="text-xs font-medium text-[#23213A]/45 bg-white border border-[#23213A]/10 rounded-full px-3 py-1">
              {progress.length} {progress.length === 1 ? 'lesson' : 'lessons'}
            </span>
          </div>

          <div className="bg-white rounded-2xl border border-[#23213A]/8 shadow-sm overflow-hidden">
            {progress.length > 0 ? (
              <ul className="divide-y divide-[#23213A]/5">
                {progress.map((item) => {
                  const meta = STATUS_META[item.status] || STATUS_META.not_started;
                  const pct = Math.max(0, Math.min(100, Number(item.progress_percentage) || 0));
                  return (
                    <li key={item.id} className="px-5 md:px-6 py-4 flex items-center gap-4 hover:bg-[#FBF7EE] transition">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-[#23213A] truncate">Lesson #{item.lesson_id}</p>
                        <div className="mt-2 h-1.5 w-full max-w-xs rounded-full bg-[#23213A]/8 overflow-hidden">
                          <div className={`h-full rounded-full transition-all ${meta.bar}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      <span className={`hidden sm:inline-flex text-xs font-semibold px-2.5 py-1 rounded-full border ${meta.cls}`}>
                        {meta.label}
                      </span>
                      <span className="text-sm font-semibold text-[#23213A]/70 tabular-nums w-12 text-right">
                        {pct}%
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="px-6 py-12 text-center">
                <div className="w-14 h-14 rounded-2xl bg-[#E3A857]/12 flex items-center justify-center mx-auto mb-4">
                  <Sprout className="w-7 h-7 text-[#E3A857]" strokeWidth={1.5} />
                </div>
                <p className="font-display text-lg text-[#23213A]">Your journey starts here</p>
                <p className="text-sm text-[#23213A]/50 mt-1.5 max-w-sm mx-auto">
                  Open the Bible or pick a devotion today — every step of obedience counts.
                </p>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mt-6">
                  <Link href="/bible" prefetch={false} className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#23213A] text-[#FBF7EE] text-sm font-medium rounded-xl hover:bg-[#171B33] transition">
                    <BookOpen className="w-4 h-4" /> Read the Bible
                  </Link>
                  <Link href="/devotions" prefetch={false} className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#23213A]/15 text-[#23213A] text-sm font-medium rounded-xl hover:bg-[#23213A]/5 transition">
                    <Sparkles className="w-4 h-4 text-[#E3A857]" /> Today&apos;s Devotion
                  </Link>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
