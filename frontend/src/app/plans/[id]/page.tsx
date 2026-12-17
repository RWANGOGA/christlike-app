'use client';
/* One reading plan: today's reading, progress ring and the full schedule. */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Check, BookOpen, RotateCcw, LogOut, Play, ChevronDown } from 'lucide-react';
import { PageShell, PageHeader, Card, Spinner, btn } from '@/components/ui';
import { api, API_URL } from '@/lib/api';

interface Reading { book_id: string; book_name: string; chapter: number }
interface Day { day: number; label: string; readings: Reading[]; done: boolean }
interface Detail {
  id: string; title: string; description: string; tag: string; days: number; chapters: number;
  enrollment: { days_done: number; percent: number; completed_at: string | null; next_day: { day: number; label: string; readings: Reading[] } | null } | null;
  schedule: Day[];
}

function Ring({ percent }: { percent: number }) {
  const r = 42, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 100 100" className="w-28 h-28 -rotate-90" aria-hidden>
      <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeWidth="8" className="text-cream/15" />
      <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)} className="text-gold transition-all duration-700" />
    </svg>
  );
}

const readerHref = (planId: string, day: number, r: Reading) => `/bible?book=${r.book_id}&chapter=${r.chapter}&plan=${planId}&day=${day}`;

export default function PlanDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [plan, setPlan] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [busyDay, setBusyDay] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const signedIn = typeof window !== 'undefined' && !!localStorage.getItem('token');

  const load = async () => {
    const token = localStorage.getItem('token');
    const r = await fetch(`${API_URL}/api/plans/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!r.ok) throw new Error(r.status === 404 ? 'This plan does not exist.' : 'Could not load the plan.');
    setPlan(await r.json());
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const toggleDay = async (day: number, done: boolean) => {
    if (!signedIn) { window.location.href = '/'; return; }
    setBusyDay(day);
    try {
      const res = await api.post(`/api/plans/${id}/days/${day}`, { done });
      setPlan((p) => p && ({ ...p, enrollment: res.enrollment, schedule: p.schedule.map((d) => (d.day === day ? { ...d, done } : d)) }));
      if (res.finished) setCelebrate(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusyDay(null);
    }
  };

  const start = async (restart = false) => {
    if (!signedIn) { window.location.href = '/'; return; }
    if (restart && !confirm('Start this plan again from day 1? Your ticks will be cleared.')) return;
    await api.post(`/api/plans/${id}/start`, { restart });
    setCelebrate(false);
    await load();
  };

  const leave = async () => {
    if (!confirm('Stop following this plan? Your progress will be removed.')) return;
    await api.del(`/api/plans/${id}`);
    await load();
  };

  const next = plan?.enrollment?.next_day;
  // show the next week around today by default; full schedule on demand
  const visible = useMemo(() => {
    if (!plan) return [];
    if (showAll) return plan.schedule;
    const from = Math.max(0, (next?.day ?? 1) - 3);
    return plan.schedule.slice(from, from + 10);
  }, [plan, showAll, next]);

  if (error && !plan) return <PageShell><p className="text-sm text-red-700">{error}</p></PageShell>;
  if (!plan) return <PageShell><div className="flex justify-center py-16"><Spinner /></div></PageShell>;
  const e = plan.enrollment;

  return (
    <PageShell width="md">
      <PageHeader back={{ href: '/plans', label: 'All plans' }} eyebrow={plan.tag} title={plan.title} subtitle={plan.description} />
      {error && <p className="mb-4 text-sm border rounded-xl px-4 py-3 bg-red-50 border-red-200 text-red-700">{error}</p>}

      {/* hero: progress + today */}
      <section className="rounded-3xl bg-gradient-to-br from-ink to-night text-cream p-6 md:p-8 mb-6 flex flex-col sm:flex-row gap-6 sm:items-center">
        <div className="relative flex-shrink-0 self-center">
          <Ring percent={e?.percent ?? 0} />
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-display text-2xl tabular-nums">{e?.percent ?? 0}%</span>
            <span className="text-[10px] text-cream/50">{e?.days_done ?? 0}/{plan.days} days</span>
          </div>
        </div>
        <div className="flex-1 min-w-0">
          {!e ? (
            <>
              <p className="text-sm text-cream/70">{plan.days} days · {plan.chapters} chapters</p>
              <p className="font-display text-xl mt-1">Day 1: {plan.schedule[0].label}</p>
              <button onClick={() => start(false)} className={btn('gold', 'mt-4 px-5 py-2.5')}><Play className="w-4 h-4" /> Start this plan</button>
            </>
          ) : next ? (
            <>
              <p className="text-xs font-semibold uppercase tracking-wider text-gold">Today · Day {next.day}</p>
              <p className="font-display text-2xl mt-1">{next.label}</p>
              <div className="flex flex-wrap gap-2 mt-4">
                <Link href={readerHref(plan.id, next.day, next.readings[0])} className={btn('gold', 'px-5 py-2.5')}><BookOpen className="w-4 h-4" /> Start reading</Link>
                <button onClick={() => toggleDay(next.day, true)} disabled={busyDay === next.day} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-cream/20 text-sm font-medium hover:bg-cream/10 transition">
                  <Check className="w-4 h-4" /> Mark day {next.day} done
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs font-semibold uppercase tracking-wider text-gold">Plan complete</p>
              <p className="font-display text-2xl mt-1">You read all {plan.chapters} chapters 🎉</p>
              <button onClick={() => start(true)} className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-cream/20 text-sm font-medium hover:bg-cream/10 transition"><RotateCcw className="w-4 h-4" /> Read it again</button>
            </>
          )}
        </div>
      </section>

      {celebrate && (
        <Card className="p-5 mb-6 border-emerald-200 bg-emerald-50 text-center">
          <p className="font-display text-lg text-emerald-800">You finished {plan.title}! 🎉</p>
          <p className="text-sm text-emerald-700 mt-1">“Your word is a lamp to my feet and a light to my path.” Pick your next plan when you&apos;re ready.</p>
          <Link href="/plans" className={btn('secondary', 'mt-3 px-4 py-2')}>Browse plans</Link>
        </Card>
      )}

      {/* schedule */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-ink/5">
          <h2 className="font-display text-lg text-ink">Schedule</h2>
          <span className="text-xs text-ink/45">{showAll ? `All ${plan.days} days` : 'Around today'}</span>
        </div>
        <ul className="divide-y divide-ink/5">
          {visible.map((d) => {
            const isNext = d.day === next?.day;
            return (
              <li key={d.day} className={`flex items-center gap-4 px-5 py-3.5 ${isNext ? 'bg-gold/[0.07]' : ''}`}>
                <button
                  onClick={() => toggleDay(d.day, !d.done)}
                  disabled={busyDay === d.day || !e}
                  aria-label={d.done ? `Mark day ${d.day} not done` : `Mark day ${d.day} done`}
                  aria-pressed={d.done}
                  className={`w-8 h-8 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition disabled:opacity-50 ${d.done ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-ink/20 hover:border-gold'}`}
                >
                  {d.done && <Check className="w-4 h-4" strokeWidth={3} />}
                </button>
                <div className="flex-1 min-w-0">
                  <p className={`text-xs font-semibold ${isNext ? 'text-gold-deep' : 'text-ink/40'}`}>Day {d.day}{isNext ? ' · today' : ''}</p>
                  <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                    {d.readings.map((r) => (
                      <Link key={`${r.book_id}${r.chapter}`} href={readerHref(plan.id, d.day, r)} className={`text-sm hover:text-gold-deep hover:underline underline-offset-2 ${d.done ? 'text-ink/45' : 'text-ink'}`}>
                        {r.book_name} {r.chapter}
                      </Link>
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {plan.days > 10 && (
          <button onClick={() => setShowAll((s) => !s)} className="w-full flex items-center justify-center gap-1.5 py-3 text-sm font-medium text-ink/60 hover:text-ink bg-parchment/50 border-t border-ink/5">
            {showAll ? 'Show fewer days' : `Show all ${plan.days} days`} <ChevronDown className={`w-4 h-4 transition ${showAll ? 'rotate-180' : ''}`} />
          </button>
        )}
      </Card>

      {e && (
        <div className="flex flex-wrap gap-2 mt-6">
          {!e.completed_at && <button onClick={() => start(true)} className={btn('ghost', 'px-4 py-2')}><RotateCcw className="w-4 h-4" /> Start over</button>}
          <button onClick={leave} className={btn('ghost', 'px-4 py-2 text-red-600')}><LogOut className="w-4 h-4" /> Leave plan</button>
        </div>
      )}
    </PageShell>
  );
}
