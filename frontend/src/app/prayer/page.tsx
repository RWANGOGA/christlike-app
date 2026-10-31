'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PageShell, PageHeader, Card, textareaCls, btn, Tabs, Badge, EmptyState } from '@/components/ui';
import { Heart, Send, CheckCircle2, RotateCcw, Trash2, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';

interface Prayer {
  id: number;
  content: string;
  is_anonymous: boolean;
  prayed_count: number;
  is_resolved: boolean;
  author?: string;
  is_mine?: boolean;
  you_prayed?: boolean;
  answered_at?: string | null;
  answered_note?: string | null;
  created_at: string;
}

const TABS = [
  { key: 'active', label: 'Wall' },
  { key: 'answered', label: 'Answered' },
  { key: 'mine', label: 'My Prayers' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

export default function PrayerWall() {
  const [prayers, setPrayers] = useState<Prayer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<TabKey>('active');
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedError, setFeedError] = useState('');

  // Track if we are still checking auth on the client
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [isAuthed, setIsAuthed] = useState(false);

  // mark-answered modal
  const [answerTarget, setAnswerTarget] = useState<Prayer | null>(null);
  const [answerNote, setAnswerNote] = useState('');
  const [answerSaving, setAnswerSaving] = useState(false);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        await api.get('/users/me');
        setIsAuthed(true);
      } catch {
        setIsAuthed(false);
      } finally {
        setCheckingAuth(false); // Done checking
      }
    };
    checkAuth();
  }, []);

  const feedUrl = (p: number) =>
    tab === 'mine'
      ? `/api/prayer-requests/mine?page=${p}&page_size=20`
      : `/api/prayer-requests?status_filter=${tab}&page=${p}&page_size=20`;

  const fetchPrayers = useCallback(async (p: number, append = false) => {
    setLoading(true);
    setFeedError('');
    try {
      // getPublic works signed-out (Wall/Answered are public) and never
      // redirects; it attaches the token so you_prayed / is_mine come back.
      const data = await api.getPublic(feedUrl(p));
      setPrayers((prev) => (append ? [...prev, ...data.items] : data.items));
      setTotal(data.total ?? data.items.length);
      setPage(p);
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Failed to load prayers');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => { fetchPrayers(1); }, [fetchPrayers]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setSubmitting(true);
    try {
      await api.post('/api/prayer-requests', { content, is_anonymous: isAnonymous });
      setContent('');
      setIsAnonymous(false);
      fetchPrayers(1);
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Failed to submit. Please ensure you are logged in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePray = async (id: number) => {
    if (!isAuthed) {
      window.location.href = '/';
      return;
    }
    try {
      const data = await api.post(`/api/prayer-requests/${id}/pray`, {});
      setPrayers((prev) =>
        prev.map((p) =>
          p.id === id ? { ...p, prayed_count: data.prayed_count, you_prayed: data.you_prayed } : p
        )
      );
    } catch (err) {
      console.error(err);
    }
  };

  const openAnswerModal = (p: Prayer) => {
    setAnswerTarget(p);
    setAnswerNote(p.answered_note || '');
  };

  const submitAnswer = async () => {
    if (!answerTarget) return;
    setAnswerSaving(true);
    const note = answerNote.trim() || null;
    try {
      await api.patch(`/api/prayer-requests/${answerTarget.id}/answer`, { answered: true, note });
      setPrayers((prev) =>
        prev.map((p) =>
          p.id === answerTarget.id
            ? { ...p, is_resolved: true, answered_at: new Date().toISOString(), answered_note: note }
            : p
        )
      );
      setAnswerTarget(null);
      // answered prayers leave the default Wall view
      if (tab === 'active') fetchPrayers(1);
    } catch (err: any) {
      alert(err.message || 'Could not update this prayer.');
    } finally {
      setAnswerSaving(false);
    }
  };

  const unmarkAnswered = async (p: Prayer) => {
    try {
      await api.patch(`/api/prayer-requests/${p.id}/answer`, { answered: false });
      setPrayers((prev) =>
        prev.map((x) => (x.id === p.id ? { ...x, is_resolved: false, answered_at: null, answered_note: null } : x))
      );
      if (tab === 'answered') fetchPrayers(1);
    } catch (err: any) {
      alert(err.message || 'Could not update this prayer.');
    }
  };

  const deleteMine = async (p: Prayer) => {
    if (!confirm('Delete this prayer request permanently?')) return;
    try {
      await api.del(`/api/prayer-requests/${p.id}`);
      setPrayers((prev) => prev.filter((x) => x.id !== p.id));
      setTotal((t) => Math.max(0, t - 1));
    } catch (err: any) {
      alert(err.message || 'Could not delete.');
    }
  };

  const emptyMessage =
    tab === 'answered'
      ? 'No answered prayers yet — post yours and mark it when God shows up!'
      : tab === 'mine'
      ? "You haven't posted any prayer requests yet."
      : 'No prayer requests yet. Be the first to share.';

  return (
    <PageShell width="md">
      <PageHeader
        eyebrow="Community"
        title="Prayer Wall"
        subtitle="Share your burdens, stand in agreement, and praise God for His answers."
      />

      {/* Tabs */}
      <div className="mb-6">
        <Tabs tabs={TABS.map((t) => ({ key: t.key, label: t.label, icon: t.key === 'answered' ? Sparkles : undefined }))} active={tab} onChange={(k) => setTab(k as TabKey)} />
      </div>

      {/* Show a loading state while checking auth to prevent hydration mismatch */}
      {checkingAuth ? (
        <Card className="p-8 mb-8 flex items-center justify-center h-32">
          <div className="w-6 h-6 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
        </Card>
      ) : isAuthed && tab !== 'answered' ? (
        <Card className="p-4 md:p-6 mb-8">
          <form onSubmit={handleSubmit}>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Share your prayer request..."
              rows={3}
              className={`${textareaCls} resize-none`}
              required
            />
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mt-4">
              <label className="flex items-center gap-2 text-sm text-ink/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                  className="rounded border-ink/20 text-gold focus:ring-gold"
                />
                Post anonymously
              </label>
              <button type="submit" disabled={submitting} className={btn('primary', 'w-full sm:w-auto px-5 py-2.5')}>
                <Send className="w-4 h-4" /> {submitting ? 'Sending…' : 'Submit Request'}
              </button>
            </div>
          </form>
        </Card>
      ) : tab !== 'answered' && tab !== 'mine' ? (
        <Card className="p-6 md:p-8 mb-8 text-center">
          <Heart className="w-10 h-10 text-gold/40 mx-auto mb-3" strokeWidth={1.5} />
          <p className="text-ink/70 mb-4">Please log in to share your prayer requests with the community.</p>
          <button onClick={() => (window.location.href = '/')} className={btn('primary', 'px-6 py-2.5')}>
            Log In to Pray
          </button>
        </Card>
      ) : null}

      {/* Prayer Feed */}
      {loading && prayers.length === 0 ? (
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
        </div>
      ) : feedError ? (
        <Card className="p-6 text-center">
          <p className="text-ink/60 text-sm mb-3">{feedError}</p>
          <button onClick={() => fetchPrayers(1)} className={btn('primary', 'px-4 py-2')}>Retry</button>
        </Card>
      ) : tab === 'mine' && !isAuthed ? (
        <Card className="p-8 text-center">
          <p className="text-ink/60 mb-4">Sign in to see the prayers you have posted.</p>
          <button onClick={() => (window.location.href = '/')} className={btn('primary', 'px-6 py-2.5')}>Log In</button>
        </Card>
      ) : prayers.length > 0 ? (
        <div className="space-y-4">
          {prayers.map((p) => (
            <Card key={p.id} className="p-4 md:p-6">
              {p.answered_at && (
                <div className="mb-3">
                  <Badge tone="gold"><CheckCircle2 className="w-3.5 h-3.5" /> Answered {new Date(p.answered_at).toLocaleDateString()}</Badge>
                </div>
              )}
              {p.answered_note && (
                <p className="text-sm italic text-ink/65 bg-gold/5 border-l-2 border-gold rounded-r-lg px-3 py-2 mb-3">
                  "{p.answered_note}"
                </p>
              )}
              <p className={`text-ink/80 leading-relaxed mb-4 ${p.answered_at ? 'opacity-80' : ''}`}>{p.content}</p>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-ink/5">
                <span className="text-xs text-ink/40">
                  {p.author || (p.is_anonymous ? 'Anonymous' : 'User')} • {new Date(p.created_at).toLocaleDateString()}
                  {p.is_mine && <span className="ml-2 px-1.5 py-0.5 rounded bg-ink/5 text-ink/60">yours</span>}
                </span>
                <div className="flex items-center gap-2">
                  {/* Owner actions */}
                  {p.is_mine && !p.answered_at && (
                    <>
                      <button onClick={() => openAnswerModal(p)} className={btn('gold', 'px-3 py-1.5 text-xs rounded-full')}>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Mark answered
                      </button>
                      <button
                        onClick={() => deleteMine(p)}
                        className="p-2 rounded-full text-ink/35 hover:text-red-600 hover:bg-red-50 transition"
                        aria-label="Delete my prayer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                  {p.is_mine && p.answered_at && (
                    <button
                      onClick={() => unmarkAnswered(p)}
                      className={btn('secondary', 'px-3 py-1.5 text-xs rounded-full')}
                      title="Un-mark this answer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Unmark
                    </button>
                  )}
                  <button
                    onClick={() => handlePray(p.id)}
                    disabled={!!p.answered_at}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-full transition text-sm font-medium ${
                      p.you_prayed ? 'bg-gold text-night' : 'bg-gold/10 text-gold hover:bg-gold/20'
                    } disabled:opacity-40 disabled:cursor-not-allowed`}
                  >
                    <Heart className="w-4 h-4" fill="currentColor" />
                    <span>{p.prayed_count}</span>
                    <span className="hidden sm:inline">{p.you_prayed ? 'You prayed' : 'Prayed'}</span>
                  </button>
                </div>
              </div>
            </Card>
          ))}
          {prayers.length < total && (
            <div className="text-center pt-2">
              <button onClick={() => fetchPrayers(page + 1, true)} disabled={loading} className={btn('secondary', 'px-5 py-2.5')}>
                {loading ? 'Loading…' : `Load more (${total - prayers.length} remaining)`}
              </button>
            </div>
          )}
        </div>
      ) : (
        <EmptyState icon={Heart} title="Nothing here yet" message={emptyMessage} />
      )}

      {/* Mark-answered modal */}
      {answerTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={() => setAnswerTarget(null)}>
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2.5 mb-4">
              <CheckCircle2 className="w-6 h-6 text-gold" />
              <h2 className="font-display text-lg text-ink">Praise report</h2>
            </div>
            <p className="text-sm text-ink/60 mb-4 line-clamp-3 bg-cream rounded-lg px-3 py-2">
              "{answerTarget.content}"
            </p>
            <label className="block text-sm font-medium text-ink/75 mb-1.5">
              How did God answer? <span className="font-normal text-ink/45">(optional, shared with the wall)</span>
            </label>
            <textarea
              value={answerNote}
              onChange={(e) => setAnswerNote(e.target.value)}
              placeholder="e.g. The exam results came through — the Lord opened the door!"
              rows={3}
              className={`${textareaCls} resize-none`}
            />
            <div className="flex flex-col gap-2.5 mt-5">
              <button onClick={submitAnswer} disabled={answerSaving} className={btn('gold', 'w-full px-5 py-2.5')}>
                <CheckCircle2 className="w-4 h-4" /> {answerSaving ? 'Saving…' : 'Mark as Answered'}
              </button>
              <Link
                href={`/testimonies?prayer_id=${answerTarget.id}&title=${encodeURIComponent('God answered my prayer')}&story=${encodeURIComponent(answerNote || answerTarget.content)}`}
                className={btn('secondary', 'w-full px-5 py-2.5')}
              >
                <Sparkles className="w-4 h-4" /> Share this as a testimony
              </Link>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
