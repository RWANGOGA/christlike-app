'use client';
import { useState, useEffect } from 'react';
import { api } from '@/lib/api';
import { PageShell, PageHeader, Card, Modal, btn } from '@/components/ui';
import { Calendar, BookOpen, CheckCircle } from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8002';

interface Devotion {
  id: number;
  title: string;
  date: string;
  bible_reference: string;
  content: string;
  author: string;
}

// 'YYYY-MM-DD' is parsed as UTC midnight, which shows the previous day west of UTC.
const fmt = (d: string, long = false) =>
  new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T00:00:00` : d).toLocaleDateString(undefined, long ? { year: 'numeric', month: 'long', day: 'numeric' } : undefined);

export default function DevotionsPage() {
  const [todayDevotion, setTodayDevotion] = useState<Devotion | null>(null);
  const [allDevotions, setAllDevotions] = useState<Devotion[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Devotion | null>(null);

  const [completedIds, setCompletedIds] = useState<number[]>([]);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [markingId, setMarkingId] = useState<number | null>(null);
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [todayRes, allRes] = await Promise.all([
          fetch(`${API_URL}/api/devotions/today`),
          fetch(`${API_URL}/api/devotions`),
        ]);
        if (todayRes.ok) setTodayDevotion(await todayRes.json());
        let items: Devotion[] = [];
        if (allRes.ok) { items = (await allRes.json()).items; setAllDevotions(items); }
        const linked = Number(new URLSearchParams(window.location.search).get('id'));
        if (linked) {
          const hit = items.find((d) => d.id === linked);
          if (hit) setSelected(hit);
        }
        try {
          const completed = await api.get('/users/me/completed-devotions');
          setCompletedIds(completed.completed_ids || []);
        } catch { /* not logged in — page still works */ }
      } catch (err) {
        console.error('Failed to fetch devotions', err);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const loadStats = async (id: number) => {
    if (counts[id] !== undefined) return;
    try {
      const res = await fetch(`${API_URL}/api/devotions/${id}/stats`);
      if (res.ok) {
        const data = await res.json();
        setCounts((p) => ({ ...p, [id]: data.completed_count }));
      }
    } catch { /* non-critical */ }
  };

  const markRead = async (id: number) => {
    if (!localStorage.getItem('token')) { window.location.href = '/'; return; }
    setMarkingId(id);
    try {
      const res0 = await api.post(`/api/devotions/${id}/complete`, {});
      const streak = res0?.streak;
      setToast(streak > 1 ? `Well done! 🔥 ${streak}-day streak.` : 'Well done! Your streak has started. 🔥');
      setCompletedIds((p) => (p.includes(id) ? p : [...p, id]));
      const res = await fetch(`${API_URL}/api/devotions/${id}/stats`);
      if (res.ok) {
        const data = await res.json();
        setCounts((p) => ({ ...p, [id]: data.completed_count }));
      }
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not save. Please try again.');
    } finally {
      setMarkingId(null);
    }
  };

  useEffect(() => { if (todayDevotion) loadStats(todayDevotion.id); }, [todayDevotion]);
  useEffect(() => { if (selected) loadStats(selected.id); }, [selected]);

  const ReadButton = ({ d }: { d: Devotion }) => {
    const done = completedIds.includes(d.id);
    const busy = markingId === d.id;
    return (
      <button
        onClick={() => markRead(d.id)}
        disabled={done || busy}
        className={btn(done ? 'secondary' : 'primary', 'px-5 py-2.5')}
      >
        <CheckCircle className="w-4 h-4" />
        {done ? 'Marked as Read' : busy ? 'Saving…' : 'Mark as Read'}
      </button>
    );
  };

  return (
    <PageShell width="lg">
      <PageHeader
        eyebrow="Daily Bread"
        title="Devotions"
        subtitle="A few honest minutes each morning to anchor your heart in what is true."
      />

      {loading ? (
        <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" /></div>
      ) : (
        <>
          {todayDevotion && (
            <Card className="p-6 md:p-10 mb-10 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-64 h-64 bg-gold/5 rounded-full -mr-32 -mt-32" />
              <div className="relative">
                <div className="flex items-center gap-2 text-gold-deep mb-4">
                  <Calendar className="w-4 h-4" strokeWidth={2} />
                  <span className="text-xs uppercase tracking-widest font-semibold">Today’s Devotion</span>
                </div>
                <h2 className="font-display text-2xl md:text-3xl text-ink mb-2">{todayDevotion.title}</h2>
                <p className="text-sm text-ink/50 mb-6">By {todayDevotion.author} • {todayDevotion.bible_reference}</p>
                <div className="text-ink/80 leading-relaxed whitespace-pre-wrap">{todayDevotion.content}</div>
                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <ReadButton d={todayDevotion} />
                  {counts[todayDevotion.id] !== undefined && (
                    <span className="text-xs text-ink/50">
                      {counts[todayDevotion.id]} {counts[todayDevotion.id] === 1 ? 'person has' : 'people have'} read this
                    </span>
                  )}
                </div>
              </div>
            </Card>
          )}

          <h3 className="font-display text-lg text-ink mb-4">Recent Devotions</h3>
          <Card className="divide-y divide-ink/5 overflow-hidden">
            {allDevotions.length > 0 ? (
              allDevotions.map((dev) => (
                <button
                  key={dev.id}
                  onClick={() => setSelected(dev)}
                  className="w-full text-left p-4 md:p-5 flex items-center justify-between hover:bg-cream transition"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-gold/12 flex items-center justify-center flex-shrink-0">
                      <BookOpen className="w-5 h-5 text-gold-deep" strokeWidth={1.5} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="font-medium text-ink truncate">{dev.title}</h4>
                        {completedIds.includes(dev.id) && <CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0" />}
                      </div>
                      <p className="text-xs text-ink/50 mt-0.5">{dev.bible_reference} • {dev.author}</p>
                    </div>
                  </div>
                  <span className="text-xs text-ink/40 font-medium flex-shrink-0 ml-4">{fmt(dev.date)}</span>
                </button>
              ))
            ) : (
              <div className="p-8 text-center text-ink/50">No past devotions available yet.</div>
            )}
          </Card>
        </>
      )}

      <Modal open={!!selected} onClose={() => setSelected(null)} title={selected?.title || ''}>
        {selected && (
          <>
            <div className="flex items-center gap-2 text-gold-deep mb-4">
              <Calendar className="w-4 h-4" strokeWidth={2} />
              <span className="text-xs uppercase tracking-widest font-semibold">{fmt(selected.date, true)}</span>
            </div>
            <p className="text-sm text-ink/50 mb-6">By {selected.author} • {selected.bible_reference}</p>
            <div className="text-ink/80 leading-relaxed whitespace-pre-wrap">{selected.content}</div>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <ReadButton d={selected} />
              {counts[selected.id] !== undefined && (
                <span className="text-xs text-ink/50">
                  {counts[selected.id]} {counts[selected.id] === 1 ? 'person has' : 'people have'} read this
                </span>
              )}
            </div>
          </>
        )}
      </Modal>
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] bg-ink text-cream text-sm px-4 py-2.5 rounded-full shadow-lg" role="status">{toast}</div>
      )}
    </PageShell>
  );
}
