'use client';
/* Reading plans: pick one (or several), see your progress at a glance. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarCheck, Clock, BookOpen, ArrowRight, Check } from 'lucide-react';
import { PageShell, PageHeader, Card, Spinner, Badge, btn } from '@/components/ui';
import { api, API_URL } from '@/lib/api';

export interface PlanSummary {
  id: string;
  title: string;
  description: string;
  tag: string;
  days: number;
  chapters: number;
  enrollment: {
    days_done: number;
    percent: number;
    completed_at: string | null;
    next_day: { day: number; label: string } | null;
  } | null;
}

const ACCENTS = ['from-[#4a3f3f] to-[#33292a]', 'from-[#6b4f4f] to-[#3f2f30]', 'from-[#5a4a3c] to-[#33292a]', 'from-[#4f4a5a] to-[#2e2933]', 'from-[#3f4a45] to-[#2a332e]', 'from-[#5b4545] to-[#2f2525]'];

export default function PlansPage() {
  const [plans, setPlans] = useState<PlanSummary[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    fetch(`${API_URL}/api/plans`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => { if (!cancelled) setPlans(d.items); })
      .catch(() => { if (!cancelled) setError('Could not load reading plans.'); });
    return () => { cancelled = true; };
  }, []);

  const start = async (id: string) => {
    if (!localStorage.getItem('token')) { window.location.href = '/'; return; }
    setBusy(id);
    try {
      await api.post(`/api/plans/${id}/start`, {});
      window.location.href = `/plans/${id}`;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the plan.');
      setBusy(null);
    }
  };

  const mine = plans?.filter((p) => p.enrollment) ?? [];
  const others = plans?.filter((p) => !p.enrollment) ?? [];

  return (
    <PageShell width="lg">
      <PageHeader
        eyebrow="Today"
        title="Reading Plans"
        subtitle="A small, clear reading each day. Your progress is saved and every finished day counts toward your streak."
      />
      {error && <p className="mb-6 text-sm border rounded-xl px-4 py-3 bg-red-50 border-red-200 text-red-700">{error}</p>}
      {!plans ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : (
        <>
          {mine.length > 0 && (
            <section className="mb-10">
              <h2 className="font-display text-xl text-ink mb-4">Your plans</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {mine.map((p) => {
                  const e = p.enrollment!;
                  return (
                    <Link key={p.id} href={`/plans/${p.id}`} className="group">
                      <Card className="p-5 h-full hover:border-gold/40 transition">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="font-display text-lg text-ink group-hover:text-gold-deep transition">{p.title}</h3>
                            <p className="text-xs text-ink/50 mt-0.5">{e.days_done} of {p.days} days · {e.percent}%</p>
                          </div>
                          {e.completed_at ? <Badge tone="green"><Check className="w-3 h-3" /> Finished</Badge> : <Badge tone="gold">In progress</Badge>}
                        </div>
                        <div className="mt-4 h-2 rounded-full bg-ink/[0.06] overflow-hidden">
                          <div className="h-full rounded-full bg-gradient-to-r from-gold to-gold-deep" style={{ width: `${Math.max(2, e.percent)}%` }} />
                        </div>
                        {e.next_day ? (
                          <p className="text-sm text-ink/70 mt-4 flex items-center gap-2">
                            <span className="text-xs font-semibold text-gold-deep">Day {e.next_day.day}</span> {e.next_day.label}
                            <ArrowRight className="w-4 h-4 ml-auto text-ink/30 group-hover:text-gold-deep group-hover:translate-x-0.5 transition" />
                          </p>
                        ) : (
                          <p className="text-sm text-ink/60 mt-4">Well done, good and faithful servant. 🎉</p>
                        )}
                      </Card>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          <section>
            <h2 className="font-display text-xl text-ink mb-4">{mine.length ? 'More plans' : 'Choose a plan'}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {others.map((p, i) => (
                <Card key={p.id} className="overflow-hidden flex flex-col">
                  <div className={`relative h-28 bg-gradient-to-br ${ACCENTS[i % ACCENTS.length]} p-5 flex flex-col justify-end`}>
                    <CalendarCheck className="absolute top-4 right-4 w-10 h-10 text-gold/25" strokeWidth={1.2} />
                    <span className="self-start text-[11px] font-semibold uppercase tracking-wider text-gold bg-black/20 rounded-full px-2.5 py-1">{p.tag}</span>
                  </div>
                  <div className="p-5 flex flex-col flex-1">
                    <h3 className="font-display text-lg text-ink leading-snug">{p.title}</h3>
                    <p className="text-sm text-ink/60 mt-1.5 leading-relaxed flex-1">{p.description}</p>
                    <div className="flex items-center gap-4 text-xs text-ink/45 mt-4">
                      <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {p.days} days</span>
                      <span className="flex items-center gap-1"><BookOpen className="w-3.5 h-3.5" /> {p.chapters} chapters</span>
                    </div>
                    <div className="flex gap-2 mt-4">
                      <button onClick={() => start(p.id)} disabled={busy === p.id} className={btn('primary', 'flex-1 px-4 py-2.5')}>
                        {busy === p.id ? 'Starting…' : 'Start plan'}
                      </button>
                      <Link href={`/plans/${p.id}`} className={btn('secondary', 'px-4 py-2.5')}>Preview</Link>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </section>
        </>
      )}
    </PageShell>
  );
}
