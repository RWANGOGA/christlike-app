'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Sidebar from '@/components/Sidebar';
import { Heart, Send, CheckCircle2, RotateCcw, Trash2, X, Sparkles } from 'lucide-react';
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

  // 👇 FIX: Track if we are still checking auth on the client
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

  return (
    <div className="flex bg-[#FBF7EE] min-h-screen">
      <Sidebar />
      <div className="flex-1 ml-0 md:ml-64 pt-20 md:pt-8 px-4 md:px-8 pb-8 max-w-3xl mx-auto w-full">
        <header className="mb-6">
          <h1 className="font-[family-name:var(--font-display)] text-xl md:text-2xl text-[#23213A]">Prayer Wall</h1>
          <p className="text-[#23213A]/50 mt-1 text-sm md:text-base">Share your burdens, stand in agreement, and praise God for His answers.</p>
        </header>

        {/* Tabs */}
        <div className="flex gap-1.5 mb-6 bg-white border border-[#23213A]/10 rounded-xl p-1.5 w-fit max-w-full overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition ${
                tab === t.key ? 'bg-[#23213A] text-[#FBF7EE]' : 'text-[#23213A]/60 hover:bg-[#23213A]/5'
              }`}
            >
              {t.label}
              {t.key === 'answered' && (
                <Sparkles className="inline w-3.5 h-3.5 ml-1.5 text-[#E3A857]" />
              )}
            </button>
          ))}
        </div>

        {/* 👇 FIX: Show a loading state while checking auth to prevent hydration mismatch */}
        {checkingAuth ? (
          <div className="bg-white p-8 rounded-2xl border border-[#23213A]/10 shadow-sm mb-8 flex items-center justify-center h-32">
            <div className="w-6 h-6 border-2 border-[#23213A]/20 border-t-[#23213A] rounded-full animate-spin" />
          </div>
        ) : isAuthed && tab !== 'answered' ? (
          <form onSubmit={handleSubmit} className="bg-white p-4 md:p-6 rounded-2xl border border-[#23213A]/10 shadow-sm mb-8">
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Share your prayer request..."
              rows={3}
              className="w-full px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857] resize-none"
              required
            />
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mt-4">
              <label className="flex items-center gap-2 text-sm text-[#23213A]/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                  className="rounded border-[#23213A]/20 text-[#E3A857] focus:ring-[#E3A857]"
                />
                Post anonymously
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#23213A] text-[#FBF7EE] text-sm font-medium hover:bg-[#171B33] transition disabled:opacity-50"
              >
                <Send className="w-4 h-4" /> {submitting ? 'Sending...' : 'Submit Request'}
              </button>
            </div>
          </form>
        ) : tab !== 'answered' && tab !== 'mine' ? (
          <div className="bg-white p-6 md:p-8 rounded-2xl border border-[#23213A]/10 shadow-sm mb-8 text-center">
            <Heart className="w-10 h-10 text-[#E3A857]/40 mx-auto mb-3" strokeWidth={1.5} />
            <p className="text-[#23213A]/70 mb-4">Please log in to share your prayer requests with the community.</p>
            <button
              onClick={() => (window.location.href = '/')}
              className="px-6 py-2.5 rounded-lg bg-[#23213A] text-[#FBF7EE] text-sm font-medium hover:bg-[#171B33] transition"
            >
              Log In to Pray
            </button>
          </div>
        ) : null}

        {/* Prayer Feed */}
        {loading && prayers.length === 0 ? (
          <div className="flex items-center justify-center h-64">
            <div className="w-8 h-8 border-2 border-[#23213A]/20 border-t-[#23213A] rounded-full animate-spin" />
          </div>
        ) : feedError ? (
          <div className="bg-white p-6 rounded-2xl border border-[#23213A]/10 text-center">
            <p className="text-[#23213A]/60 text-sm mb-3">{feedError}</p>
            <button onClick={() => fetchPrayers(1)} className="px-4 py-2 rounded-lg bg-[#23213A] text-[#FBF7EE] text-sm">Retry</button>
          </div>
        ) : tab === 'mine' && !isAuthed ? (
          <div className="bg-white p-8 rounded-2xl border border-[#23213A]/10 text-center">
            <p className="text-[#23213A]/60 mb-4">Sign in to see the prayers you have posted.</p>
            <button onClick={() => (window.location.href = '/')} className="px-6 py-2.5 rounded-lg bg-[#23213A] text-[#FBF7EE] text-sm font-medium">Log In</button>
          </div>
        ) : prayers.length > 0 ? (
          <div className="space-y-4">
            {prayers.map((p) => (
              <div key={p.id} className="bg-white p-4 md:p-6 rounded-2xl border border-[#23213A]/10 shadow-sm">
                {p.answered_at && (
                  <div className="mb-3 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E3A857]/15 border border-[#E3A857]/30">
                    <CheckCircle2 className="w-4 h-4 text-[#E3A857]" />
                    <span className="text-xs font-semibold text-[#a06a1e]">
                      Answered {new Date(p.answered_at).toLocaleDateString()}
                    </span>
                  </div>
                )}
                {p.answered_note && (
                  <p className="text-sm italic text-[#23213A]/65 bg-[#E3A857]/5 border-l-2 border-[#E3A857] rounded-r-lg px-3 py-2 mb-3">
                    "{p.answered_note}"
                  </p>
                )}
                <p className={`text-[#23213A]/80 leading-relaxed mb-4 ${p.answered_at ? 'opacity-80' : ''}`}>{p.content}</p>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#23213A]/5">
                  <span className="text-xs text-[#23213A]/40">
                    {p.author || (p.is_anonymous ? 'Anonymous' : 'User')} • {new Date(p.created_at).toLocaleDateString()}
                    {p.is_mine && <span className="ml-2 px-1.5 py-0.5 rounded bg-[#23213A]/5 text-[#23213A]/60">yours</span>}
                  </span>
                  <div className="flex items-center gap-2">
                    {/* Owner actions */}
                    {p.is_mine && !p.answered_at && (
                      <>
                        <button
                          onClick={() => openAnswerModal(p)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#E3A857] text-[#171B33] hover:bg-[#E3A857]/85 transition text-xs font-semibold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Mark answered
                        </button>
                        <button
                          onClick={() => deleteMine(p)}
                          className="p-2 rounded-full text-[#23213A]/35 hover:text-red-600 hover:bg-red-50 transition"
                          aria-label="Delete my prayer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    {p.is_mine && p.answered_at && (
                      <button
                        onClick={() => unmarkAnswered(p)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#23213A]/15 text-[#23213A]/55 hover:text-[#23213A] transition text-xs font-medium"
                        title="Un-mark this answer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Unmark
                      </button>
                    )}
                    <button
                      onClick={() => handlePray(p.id)}
                      disabled={!!p.answered_at}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-full transition text-sm font-medium ${
                        p.you_prayed
                          ? 'bg-[#E3A857] text-[#171B33]'
                          : 'bg-[#E3A857]/10 text-[#E3A857] hover:bg-[#E3A857]/20'
                      } disabled:opacity-40 disabled:cursor-not-allowed`}
                    >
                      <Heart className="w-4 h-4" fill="currentColor" />
                      <span>{p.prayed_count}</span>
                      <span className="hidden sm:inline">{p.you_prayed ? 'You prayed' : 'Prayed'}</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {prayers.length < total && (
              <div className="text-center pt-2">
                <button
                  onClick={() => fetchPrayers(page + 1, true)}
                  disabled={loading}
                  className="px-5 py-2.5 rounded-xl border border-[#23213A]/20 text-sm font-medium text-[#23213A] hover:bg-[#23213A]/5 transition disabled:opacity-50"
                >
                  {loading ? 'Loading…' : `Load more (${total - prayers.length} remaining)`}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white p-8 md:p-12 rounded-2xl border border-[#23213A]/10 text-center">
            <Heart className="w-12 h-12 text-[#23213A]/20 mx-auto mb-4" strokeWidth={1.5} />
            <p className="text-[#23213A]/50">
              {tab === 'answered'
                ? 'No answered prayers yet — post yours and mark it when God shows up!'
                : tab === 'mine'
                ? "You haven't posted any prayer requests yet."
                : 'No prayer requests yet. Be the first to share.'}
            </p>
          </div>
        )}
      </div>

      {/* Mark-answered modal */}
      {answerTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={() => setAnswerTarget(null)}>
          <div
            className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-6 h-6 text-[#E3A857]" />
                <h2 className="font-[family-name:var(--font-display)] text-lg text-[#23213A]">Praise report</h2>
              </div>
              <button onClick={() => setAnswerTarget(null)} className="p-1.5 rounded-lg text-[#23213A]/40 hover:bg-[#23213A]/5" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[#23213A]/60 mb-4 line-clamp-3 bg-[#FBF7EE] rounded-lg px-3 py-2">
              "{answerTarget.content}"
            </p>
            <label className="block text-sm font-medium text-[#23213A]/75 mb-1.5">
              How did God answer? <span className="font-normal text-[#23213A]/45">(optional, shared with the wall)</span>
            </label>
            <textarea
              value={answerNote}
              onChange={(e) => setAnswerNote(e.target.value)}
              placeholder="e.g. The exam results came through — the Lord opened the door!"
              rows={3}
              className="w-full px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857] resize-none"
            />
            <div className="flex flex-col gap-2.5 mt-5">
              <button
                onClick={submitAnswer}
                disabled={answerSaving}
                className="w-full flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#E3A857] text-[#171B33] text-sm font-semibold hover:bg-[#E3A857]/85 transition disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" /> {answerSaving ? 'Saving…' : 'Mark as Answered'}
              </button>
              <Link
                href={`/testimonies?prayer_id=${answerTarget.id}&title=${encodeURIComponent('God answered my prayer')}&story=${encodeURIComponent(answerNote || answerTarget.content)}`}
                className="w-full flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-[#E3A857]/50 text-[#a06a1e] text-sm font-medium hover:bg-[#E3A857]/10 transition"
              >
                <Sparkles className="w-4 h-4" /> Share this as a testimony
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
