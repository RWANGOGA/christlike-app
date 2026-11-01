'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { BookOpen, TrendingUp, Target, Flame, Music2, Heart, Sparkles, ArrowRight, Sprout } from 'lucide-react';
import { PageShell, PageHeader, Card, StatTile, EmptyState, Badge, PageSpinner } from '@/components/ui';

const STATUS_META: Record<string, { label: string; cls: string; bar: string }> = {
  completed:   { label: 'Completed',   cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', bar: 'bg-emerald-500' },
  in_progress: { label: 'In Progress', cls: 'bg-gold/15 text-gold-deep border-gold/30', bar: 'bg-gold' },
  not_started: { label: 'Not Started', cls: 'bg-ink/5 text-ink/50 border-ink/10', bar: 'bg-ink/20' },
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

  if (loading) return <PageSpinner />;

  const completed = progress.filter((p) => p.status === 'completed').length;
  const inProgress = progress.filter((p) => p.status === 'in_progress').length;

  return (
    <PageShell width="lg">
      <PageHeader
        eyebrow="Your discipleship journey"
        title={`Welcome back, ${user?.username ?? 'friend'}`}
        subtitle="Come as you are. Pick up where you left off, or begin again today."
        actions={
          user?.streak_count > 0 ? (
            <Badge tone="gold">
              <Flame className="w-3.5 h-3.5" fill="currentColor" />
              {user.streak_count}-day streak
            </Badge>
          ) : (
            <Badge tone="neutral">
              <Sprout className="w-3.5 h-3.5" strokeWidth={1.75} />
              Today is day one
            </Badge>
          )
        }
      />

      {/* Stat tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 md:gap-6 mb-10">
        <StatTile icon={BookOpen} label="Total Lessons" value={stats.total_lessons} caption={`Across ${stats.total_categories} categories`} />
        <StatTile
          icon={Target}
          iconTone="bg-emerald-50 text-emerald-600"
          label="Completed"
          value={completed}
          caption={completed > 0 ? 'Keep up the great work' : 'Your first finish awaits'}
        />
        <StatTile icon={TrendingUp} label="In Progress" value={inProgress} caption="Lessons currently active" />
      </div>

      {/* Quick actions */}
      <section className="mb-10">
        <h2 className="font-display text-xl text-ink mb-4">Continue growing</h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
          {QUICK_ACTIONS.map((a) => {
            const Icon = a.icon;
            return (
              <Link
                key={a.href}
                href={a.href}
                prefetch={false}
                className="group bg-cream rounded-2xl border border-ink/[0.06] p-5 flex flex-col gap-3 hover:border-gold/40 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-ink text-cream flex items-center justify-center group-hover:bg-gold transition-colors">
                  <Icon className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-ink">{a.label}</p>
                  <p className="text-xs text-ink/45 mt-0.5">{a.hint}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-ink/20 group-hover:text-gold group-hover:translate-x-1 mt-auto transition-all" />
              </Link>
            );
          })}
        </div>
      </section>

      {/* Journey */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-xl text-ink">Your Journey</h2>
          <span className="text-xs font-medium text-ink/45 bg-cream border border-ink/10 rounded-full px-3 py-1">
            {progress.length} {progress.length === 1 ? 'lesson' : 'lessons'}
          </span>
        </div>

        {progress.length > 0 ? (
          <Card className="overflow-hidden">
            <ul className="divide-y divide-ink/5">
              {progress.map((item) => {
                const meta = STATUS_META[item.status] || STATUS_META.not_started;
                const pct = Math.max(0, Math.min(100, Number(item.progress_percentage) || 0));
                return (
                  <li key={item.id} className="px-5 md:px-6 py-4 flex items-center gap-4 hover:bg-parchment transition">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-ink truncate">Lesson #{item.lesson_id}</p>
                      <div className="mt-2 h-1.5 w-full max-w-xs rounded-full bg-ink/8 overflow-hidden">
                        <div className={`h-full rounded-full transition-all ${meta.bar}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <span className={`hidden sm:inline-flex text-xs font-semibold px-2.5 py-1 rounded-full border ${meta.cls}`}>
                      {meta.label}
                    </span>
                    <span className="text-sm font-semibold text-ink/70 tabular-nums w-12 text-right">
                      {pct}%
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : (
          <EmptyState
            icon={Sprout}
            title="Your journey starts here"
            message="Open the Bible or pick a devotion today — every step of obedience counts."
            action={
              <>
                <Link href="/bible" prefetch={false} className="inline-flex items-center gap-2 px-5 py-2.5 bg-ink text-cream text-sm font-medium rounded-xl hover:bg-night transition">
                  <BookOpen className="w-4 h-4" /> Read the Bible
                </Link>
                <Link href="/devotions" prefetch={false} className="inline-flex items-center gap-2 px-5 py-2.5 border border-ink/15 text-ink text-sm font-medium rounded-xl hover:bg-ink/5 transition">
                  <Sparkles className="w-4 h-4 text-gold" /> Today&apos;s Devotion
                </Link>
              </>
            }
          />
        )}
      </section>
    </PageShell>
  );
}
