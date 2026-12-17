'use client';
/* Prayer Wall: share requests, pray for others (and again on later days),
   keep a personal prayer list, celebrate answered prayer. */
import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { PageShell, PageHeader, Card, textareaCls, btn, Tabs, Badge, EmptyState, Spinner } from '@/components/ui';
import { Heart, Send, CheckCircle2, RotateCcw, Trash2, Sparkles, Bookmark, BookmarkCheck, ListChecks, User as UserIcon, ArrowUp } from 'lucide-react';
import { api } from '@/lib/api';
import { timeAgo } from '@/components/NotificationBell';

interface Prayer {
  id: number;
  content: string;
  category: string | null;
  is_anonymous: boolean;
  prayed_count: number;
  is_resolved: boolean;
  author?: string;
  is_mine?: boolean;
  you_prayed?: boolean;
  prayed_today?: boolean;
  times_you_prayed?: number;
  in_my_list?: boolean;
  answered_at?: string | null;
  answered_note?: string | null;
  created_at: string;
}

const CATEGORIES = ['Health', 'Family', 'Studies & Work', 'Provision', 'Guidance', 'Salvation', 'Relationships', 'Other'];
const CATEGORY_TONE: Record<string, string> = {
  Health: 'bg-emerald-50 text-emerald-700', Family: 'bg-amber-50 text-amber-700', 'Studies & Work': 'bg-sky-50 text-sky-700',
  Provision: 'bg-lime-50 text-lime-700', Guidance: 'bg-violet-50 text-violet-700', Salvation: 'bg-rose-50 text-rose-700',
  Relationships: 'bg-pink-50 text-pink-700', Other: 'bg-ink/5 text-ink/60',
};

const TABS = [
  { key: 'active', label: 'Wall', icon: Heart },
  { key: 'list', label: 'My prayer list', icon: ListChecks },
  { key: 'answered', label: 'Answered', icon: Sparkles },
  { key: 'mine', label: 'My requests', icon: UserIcon },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const initials = (name?: string) => (name || '?').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();

export default function PrayerWall() {
  const [tab, setTab] = useState<TabKey>('active');
  const [category, setCategory] = useState<string | null>(null);
  const [prayers, setPrayers] = useState<Prayer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [isAuthed, setIsAuthed] = useState<boolean | null>(null);
  const [toast, setToast] = useState('');
  const [newCount, setNewCount] = useState(0);
  const topId = useRef<number | null>(null);

  // composer
  const [content, setContent] = useState('');
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // mark-answered sheet
  const [answerTarget, setAnswerTarget] = useState<Prayer | null>(null);
  const [answerNote, setAnswerNote] = useState('');
  const [answerSaving, setAnswerSaving] = useState(false);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t && TABS.some((x) => x.key === t)) setTab(t as TabKey);
    setIsAuthed(!!localStorage.getItem('token'));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const feedUrl = useCallback((p: number) => {
    if (tab === 'mine') return `/api/prayer-requests/mine?page=${p}&page_size=20`;
    if (tab === 'list') return `/api/prayer-requests/list?page=${p}&page_size=20`;
    return `/api/prayer-requests?status_filter=${tab}&page=${p}&page_size=20${category ? `&category=${encodeURIComponent(category)}` : ''}`;
  }, [tab, category]);

  const fetchPrayers = useCallback(async (p: number, append = false) => {
    setLoading(true);
    setFeedError('');
    try {
      const data = (tab === 'mine' || tab === 'list') ? await api.get(feedUrl(p)) : await api.getPublic(feedUrl(p));
      setPrayers((prev) => (append ? [...prev, ...data.items.filter((x: Prayer) => !prev.some((y) => y.id === x.id))] : data.items));
      setTotal(data.total ?? data.items.length);
      setPage(p);
      if (!append) { topId.current = data.items[0]?.id ?? null; setNewCount(0); }
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Failed to load prayers');
    } finally {
      setLoading(false);
    }
  }, [tab, feedUrl]);

  useEffect(() => {
    if (isAuthed === null) return;
    if ((tab === 'mine' || tab === 'list') && !isAuthed) { setPrayers([]); setLoading(false); return; }
    fetchPrayers(1);
  }, [fetchPrayers, isAuthed, tab]);

  // new requests on the wall while you read
  useEffect(() => {
    if (tab !== 'active') return;
    const t = setInterval(async () => {
      try {
        const data = await api.getPublic(feedUrl(1));
        const ids: number[] = data.items.map((x: Prayer) => x.id);
        if (topId.current !== null) {
          const idx = ids.indexOf(topId.current);
          setNewCount(idx === -1 ? ids.length : idx);
        }
      } catch { /* ignore */ }
    }, 45_000);
    return () => clearInterval(t);
  }, [tab, feedUrl]);

  const requireAuth = () => {
    if (!isAuthed) { window.location.href = '/'; return false; }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || !requireAuth()) return;
    setSubmitting(true);
    try {
      await api.post('/api/prayer-requests', { content: content.trim(), is_anonymous: isAnonymous, category: newCategory });
      setContent('');
      setIsAnonymous(false);
      setNewCategory(null);
      setToast('Your request is on the wall. People will be praying. 🙏');
      if (tab === 'active' && !category) fetchPrayers(1); else { setCategory(null); setTab('active'); }
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not post your request.');
    } finally {
      setSubmitting(false);
    }
  };

  const update = (id: number, patch: Partial<Prayer>) => setPrayers((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const handlePray = async (p: Prayer) => {
    if (!requireAuth()) return;
    try {
      const data = await api.post(`/api/prayer-requests/${p.id}/pray`, {});
      update(p.id, { prayed_count: data.prayed_count, you_prayed: true, prayed_today: true, in_my_list: p.is_mine ? p.in_my_list : true, times_you_prayed: (p.times_you_prayed || 0) + (p.prayed_today ? 0 : 1) });
      if (!p.prayed_today) setToast(p.is_mine ? 'Amen. 🙏' : 'Thank you for praying. It\'s on your prayer list now.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not save.');
    }
  };

  const toggleList = async (p: Prayer) => {
    if (!requireAuth()) return;
    try {
      if (p.in_my_list) {
        await api.del(`/api/prayer-requests/${p.id}/list`);
        if (tab === 'list') { setPrayers((prev) => prev.filter((x) => x.id !== p.id)); setTotal((t) => t - 1); }
        else update(p.id, { in_my_list: false });
      } else {
        await api.post(`/api/prayer-requests/${p.id}/list`, {});
        update(p.id, { in_my_list: true });
        setToast('Added to your prayer list.');
      }
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not update your list.');
    }
  };

  const submitAnswer = async () => {
    if (!answerTarget) return;
    setAnswerSaving(true);
    const note = answerNote.trim() || null;
    try {
      await api.patch(`/api/prayer-requests/${answerTarget.id}/answer`, { answered: true, note });
      update(answerTarget.id, { is_resolved: true, answered_at: new Date().toISOString(), answered_note: note });
      setAnswerTarget(null);
      setToast('Praise God! Everyone who prayed has been told. 🙌');
      if (tab === 'active') fetchPrayers(1);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not update this prayer.');
    } finally {
      setAnswerSaving(false);
    }
  };

  const unmarkAnswered = async (p: Prayer) => {
    try {
      await api.patch(`/api/prayer-requests/${p.id}/answer`, { answered: false });
      update(p.id, { is_resolved: false, answered_at: null, answered_note: null });
      if (tab === 'answered') fetchPrayers(1);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not update this prayer.');
    }
  };

  const deleteMine = async (p: Prayer) => {
    if (!confirm('Delete this prayer request permanently?')) return;
    try {
      await api.del(`/api/prayer-requests/${p.id}`);
      setPrayers((prev) => prev.filter((x) => x.id !== p.id));
      setTotal((t) => Math.max(0, t - 1));
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not delete.');
    }
  };

  const emptyMessage =
    tab === 'answered' ? 'No answered prayers yet. Post yours and mark it when God shows up!'
      : tab === 'mine' ? "You haven't posted any prayer requests yet."
      : tab === 'list' ? 'When you pray for someone, their request is added here so you can keep praying.'
      : category ? `No ${category.toLowerCase()} requests right now.` : 'No prayer requests yet. Be the first to share.';

  const dueToday = tab === 'list' ? prayers.filter((p) => !p.is_resolved && !p.prayed_today).length : 0;

  return (
    <PageShell width="md">
      <PageHeader eyebrow="Community" title="Prayer Wall" subtitle="Share your burdens, stand in agreement, and praise God for His answers." />

      <div className="mb-5 overflow-x-auto -mx-1 px-1">
        <Tabs tabs={TABS.map((t) => ({ key: t.key, label: t.label, icon: t.icon }))} active={tab} onChange={(k) => { setTab(k as TabKey); setPrayers([]); }} />
      </div>

      {/* composer */}
      {tab === 'active' && isAuthed && (
        <Card className="p-4 md:p-5 mb-6">
          <form onSubmit={handleSubmit}>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="What can we pray with you about?"
              rows={3}
              maxLength={2000}
              className={`${textareaCls} resize-none`}
              aria-label="Prayer request"
            />
            <div className="flex flex-wrap gap-1.5 mt-3" role="group" aria-label="Category">
              {CATEGORIES.map((c) => (
                <button key={c} type="button" onClick={() => setNewCategory(newCategory === c ? null : c)} aria-pressed={newCategory === c}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${newCategory === c ? 'bg-ink text-cream border-ink' : 'border-ink/12 text-ink/60 hover:border-ink/30'}`}>
                  {c}
                </button>
              ))}
            </div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mt-4">
              <label className="flex items-center gap-2 text-sm text-ink/70 cursor-pointer">
                <input type="checkbox" checked={isAnonymous} onChange={(e) => setIsAnonymous(e.target.checked)} className="rounded border-ink/20 text-gold focus:ring-gold" />
                Post anonymously
              </label>
              <button type="submit" disabled={submitting || !content.trim()} className={btn('primary', 'w-full sm:w-auto px-5 py-2.5')}>
                <Send className="w-4 h-4" /> {submitting ? 'Posting…' : 'Share request'}
              </button>
            </div>
          </form>
        </Card>
      )}
      {tab === 'active' && isAuthed === false && (
        <Card className="p-6 mb-6 flex flex-col sm:flex-row items-center gap-4">
          <Heart className="w-9 h-9 text-gold/50 flex-shrink-0" strokeWidth={1.5} />
          <p className="text-sm text-ink/70 flex-1 text-center sm:text-left">Sign in to share a request and let others know you prayed for them.</p>
          <Link href="/" className={btn('primary', 'px-5 py-2.5')}>Sign in</Link>
        </Card>
      )}

      {/* filters */}
      {(tab === 'active' || tab === 'answered') && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 mb-5 -mx-1 px-1">
          {[null, ...CATEGORIES].map((c) => (
            <button key={c ?? 'all'} onClick={() => setCategory(c)} aria-pressed={category === c}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition ${category === c ? 'bg-ink text-cream border-ink' : 'bg-white border-ink/10 text-ink/60 hover:border-ink/25'}`}>
              {c ?? 'All'}
            </button>
          ))}
        </div>
      )}

      {tab === 'list' && prayers.length > 0 && (
        <p className="mb-4 text-sm text-ink/60">
          {dueToday ? <><span className="font-semibold text-ink">{dueToday}</span> {dueToday === 1 ? 'request is' : 'requests are'} waiting for your prayer today.</> : 'You prayed for everyone on your list today. 🙏'}
        </p>
      )}

      {newCount > 0 && (
        <button onClick={() => { fetchPrayers(1); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
          className="sticky top-16 md:top-4 z-10 mx-auto mb-4 flex items-center gap-1.5 px-4 py-2 rounded-full bg-ink text-cream text-xs font-medium shadow-lg">
          <ArrowUp className="w-3.5 h-3.5" /> {newCount} new {newCount === 1 ? 'request' : 'requests'}
        </button>
      )}

      {/* feed */}
      {loading && prayers.length === 0 ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : feedError ? (
        <Card className="p-6 text-center">
          <p className="text-ink/60 text-sm mb-3">{feedError}</p>
          <button onClick={() => fetchPrayers(1)} className={btn('primary', 'px-4 py-2')}>Retry</button>
        </Card>
      ) : (tab === 'mine' || tab === 'list') && !isAuthed ? (
        <EmptyState icon={Heart} title="Sign in" message="Sign in to see your requests and your prayer list." action={<Link href="/" className={btn('primary', 'px-5 py-2.5')}>Sign in</Link>} />
      ) : prayers.length > 0 ? (
        <div className="space-y-4">
          {prayers.map((p) => {
            const answered = !!p.answered_at;
            return (
              <article key={p.id} className={`rounded-2xl border bg-white p-5 transition ${answered ? 'border-gold/30' : 'border-ink/[0.08]'}`}>
                <div className="flex items-start gap-3">
                  <span className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0 ${p.is_anonymous && !p.is_mine ? 'bg-ink/5 text-ink/40' : 'bg-gold/15 text-gold-deep'}`}>
                    {p.is_anonymous && !p.is_mine ? <Heart className="w-4 h-4" /> : initials(p.author)}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-sm font-medium text-ink">{p.author || 'Someone'}</span>
                      {p.is_mine && <span className="text-[11px] px-1.5 py-0.5 rounded bg-ink/5 text-ink/55">you{p.is_anonymous ? ', anonymous' : ''}</span>}
                      <span className="text-xs text-ink/40">· {timeAgo(p.created_at)}</span>
                      {p.category && <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${CATEGORY_TONE[p.category] || CATEGORY_TONE.Other}`}>{p.category}</span>}
                    </div>
                    {answered && (
                      <div className="mt-2"><Badge tone="gold"><CheckCircle2 className="w-3.5 h-3.5" /> Answered {new Date(p.answered_at!).toLocaleDateString()}</Badge></div>
                    )}
                    <p className={`text-[15px] leading-relaxed mt-2 whitespace-pre-line ${answered ? 'text-ink/60' : 'text-ink/85'}`}>{p.content}</p>
                    {p.answered_note && (
                      <p className="text-sm text-ink/75 bg-gold/[0.07] border-l-2 border-gold rounded-r-lg px-3 py-2 mt-3">
                        <span className="font-semibold text-gold-deep">Praise report: </span>{p.answered_note}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-ink/5">
                  <button
                    onClick={() => handlePray(p)}
                    disabled={answered || p.prayed_today}
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-sm font-medium transition ${p.prayed_today ? 'bg-gold text-night' : 'bg-gold/10 text-gold-deep hover:bg-gold/20'} disabled:cursor-default ${answered ? 'opacity-50' : ''}`}
                    aria-label={p.prayed_today ? 'You prayed today' : p.you_prayed ? 'Pray again' : 'I prayed'}
                  >
                    <Heart className="w-4 h-4" fill={p.you_prayed ? 'currentColor' : 'none'} />
                    <span className="tabular-nums">{p.prayed_count}</span>
                    <span className="hidden sm:inline">{p.prayed_today ? 'Prayed today' : p.you_prayed ? 'Pray again' : 'I prayed'}</span>
                  </button>
                  {!p.is_mine && !answered && (
                    <button onClick={() => toggleList(p)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition ${p.in_my_list ? 'text-gold-deep bg-gold/10' : 'text-ink/50 hover:text-ink hover:bg-ink/5'}`}
                      aria-pressed={!!p.in_my_list}>
                      {p.in_my_list ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                      {p.in_my_list ? 'On my list' : 'Add to my list'}
                    </button>
                  )}
                  {p.you_prayed && (p.times_you_prayed || 0) > 1 && <span className="text-[11px] text-ink/40">you&apos;ve prayed {p.times_you_prayed}×</span>}
                  <div className="ml-auto flex items-center gap-1.5">
                    {p.is_mine && !answered && (
                      <>
                        <button onClick={() => { setAnswerTarget(p); setAnswerNote(''); }} className={btn('gold', 'px-3 py-1.5 text-xs rounded-full')}>
                          <CheckCircle2 className="w-3.5 h-3.5" /> Mark answered
                        </button>
                        <button onClick={() => deleteMine(p)} className="p-2 rounded-full text-ink/35 hover:text-red-600 hover:bg-red-50 transition" aria-label="Delete my prayer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    {p.is_mine && answered && (
                      <button onClick={() => unmarkAnswered(p)} className={btn('ghost', 'px-3 py-1.5 text-xs rounded-full')} title="Move back to the wall">
                        <RotateCcw className="w-3.5 h-3.5" /> Unmark
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
          {prayers.length < total && (
            <div className="text-center pt-2">
              <button onClick={() => fetchPrayers(page + 1, true)} disabled={loading} className={btn('secondary', 'px-5 py-2.5')}>
                {loading ? 'Loading…' : `Load more (${total - prayers.length} remaining)`}
              </button>
            </div>
          )}
        </div>
      ) : (
        <EmptyState icon={tab === 'list' ? ListChecks : Heart} title={tab === 'list' ? 'Your prayer list is empty' : 'Nothing here yet'} message={emptyMessage} />
      )}

      {/* mark answered */}
      {answerTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={() => setAnswerTarget(null)}>
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-6 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Praise report">
            <div className="flex items-center gap-2.5 mb-4">
              <CheckCircle2 className="w-6 h-6 text-gold" />
              <h2 className="font-display text-lg text-ink">Praise report</h2>
            </div>
            <p className="text-sm text-ink/60 mb-4 line-clamp-3 bg-cream rounded-lg px-3 py-2">“{answerTarget.content}”</p>
            <label className="block text-sm font-medium text-ink/75 mb-1.5">
              How did God answer? <span className="font-normal text-ink/45">(optional, shared on the wall)</span>
            </label>
            <textarea value={answerNote} onChange={(e) => setAnswerNote(e.target.value)} placeholder="e.g. The results came through: the Lord opened the door!" rows={3} className={`${textareaCls} resize-none`} />
            <p className="text-xs text-ink/45 mt-2">Everyone who prayed for this will get a notification.</p>
            <div className="flex flex-col gap-2.5 mt-5">
              <button onClick={submitAnswer} disabled={answerSaving} className={btn('gold', 'w-full px-5 py-2.5')}>
                <CheckCircle2 className="w-4 h-4" /> {answerSaving ? 'Saving…' : 'Mark as answered'}
              </button>
              <Link
                href={`/testimonies?prayer_id=${answerTarget.id}&title=${encodeURIComponent('God answered my prayer')}&story=${encodeURIComponent((answerNote || answerTarget.content).slice(0, 1500))}`}
                className={btn('secondary', 'w-full px-5 py-2.5')}
              >
                <Sparkles className="w-4 h-4" /> Share this as a testimony
              </Link>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] bg-ink text-cream text-sm px-4 py-2.5 rounded-full shadow-lg" role="status">{toast}</div>
      )}
    </PageShell>
  );
}
