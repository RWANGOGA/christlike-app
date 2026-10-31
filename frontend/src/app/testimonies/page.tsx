'use client';
/* Testimonies — public feed of approved stories + a share form (optionally
   with audio/video). Prefilled from an answered prayer via ?prayer_id&title&story. */
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Sidebar from '@/components/Sidebar';
import { api, API_URL } from '@/lib/api';
import {
  Sparkles, ArrowLeft, Upload, Link2, Clock, Pencil, Trash2, Mic2,
} from 'lucide-react';

interface Testimony {
  id: number;
  title: string;
  story: string;
  category: string;
  is_anonymous: boolean;
  author: string;
  media_url: string | null;
  media_type: string | null;
  is_approved: boolean;
  prayer_id: number | null;
  created_at: string | null;
  is_mine: boolean;
}

const CATEGORIES = ['Encouragement', 'Healing', 'Provision', 'Salvation', 'Other'];

const getToken = () => (typeof window !== 'undefined' ? localStorage.getItem('token') : null);

export default function TestimoniesPage() {
  // ---- feed ----
  const [items, setItems] = useState<Testimony[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState<string | null>(null);
  const [mineMode, setMineMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState('');

  // ---- form ----
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [story, setStory] = useState('');
  const [formCategory, setFormCategory] = useState('Encouragement');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [prayerId, setPrayerId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // ---- media attach ----
  const [mediaMode, setMediaMode] = useState<'none' | 'upload' | 'link'>('none');
  const [mediaType, setMediaType] = useState<'audio' | 'video'>('audio');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaPublicId, setMediaPublicId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [cloud_ready, setCloudReady] = useState(false);
  const [isAuthed, setIsAuthed] = useState(false);

  useEffect(() => {
    setIsAuthed(!!getToken());
    fetch(`${API_URL}/api/media/status`)
      .then((r) => (r.ok ? r.json() : { configured: false }))
      .then((d: { configured: boolean }) => setCloudReady(d.configured))
      .catch(() => setCloudReady(false));

    // prefill from an answered prayer
    const params = new URLSearchParams(window.location.search);
    if (params.get('prayer_id')) {
      setPrayerId(Number(params.get('prayer_id')));
      setTitle(params.get('title') || 'God answered my prayer');
      setStory(params.get('story') || '');
      setFormCategory('Provision');
      setFormOpen(true);
    }
  }, []);

  const feedUrl = useCallback((p: number) => {
    const cat = category ? `&category=${encodeURIComponent(category)}` : '';
    if (mineMode) return `/api/testimonies/mine?page=${p}&page_size=12`;
    return `/api/testimonies?page=${p}&page_size=12${cat}`;
  }, [category, mineMode]);

  const fetchFeed = useCallback((p: number, append = false) => {
    setLoading(true);
    setFeedError('');
    const url = feedUrl(p);
    (mineMode ? api.get(url) : api.getPublic(url))
      .then((data: { items: Testimony[]; total: number }) => {
        setItems((prev) => (append ? [...prev, ...data.items] : data.items));
        setTotal(data.total);
        setPage(p);
      })
      .catch((e: Error) => setFeedError(e.message))
      .finally(() => setLoading(false));
  }, [feedUrl, mineMode]);

  useEffect(() => { fetchFeed(1); }, [fetchFeed]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setStory('');
    setFormCategory('Encouragement');
    setIsAnonymous(false);
    setPrayerId(null);
    setMediaMode('none');
    setMediaUrl('');
    setMediaPublicId(null);
    setUploadProgress(null);
    setFormError('');
  };

  const startEdit = (t: Testimony) => {
    setEditingId(t.id);
    setTitle(t.title);
    setStory(t.story);
    setFormCategory(t.category);
    setIsAnonymous(t.is_anonymous);
    setPrayerId(t.prayer_id);
    if (t.media_url) {
      setMediaMode('link');
      setMediaType((t.media_type as 'audio' | 'video') || 'audio');
      setMediaUrl(t.media_url);
    } else {
      setMediaMode('none');
      setMediaUrl('');
    }
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFile = async (file: File | null) => {
    if (!file) return;
    setUploadProgress(0);
    setFormError('');
    try {
      const res = await api.uploadWithProgress(
        `/api/media/upload?kind=${mediaType}`,
        file,
        (pct) => setUploadProgress(pct)
      );
      setMediaUrl(res.secure_url);
      setMediaPublicId(res.public_id);
      setUploadProgress(null);
    } catch (e) {
      setUploadProgress(null);
      setFormError(e instanceof Error ? e.message : 'Upload failed');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !story.trim()) {
      setFormError('A title and the full story are required.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    const payload = {
      title: title.trim(),
      story,
      category: formCategory,
      is_anonymous: isAnonymous,
      media_url: mediaMode === 'none' ? null : mediaUrl.trim() || null,
      media_public_id: mediaMode === 'upload' ? mediaPublicId : null,
      media_type: mediaMode === 'none' || !mediaUrl.trim() ? null : mediaType,
      prayer_id: prayerId,
    };
    try {
      if (editingId) {
        await api.patch(`/api/testimonies/${editingId}`, payload);
      } else {
        await api.post('/api/testimonies', payload);
      }
      resetForm();
      setFormOpen(false);
      setMineMode(true); // show the pending item right away
      fetchFeed(1);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save your testimony.');
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async (t: Testimony) => {
    if (!confirm(`Delete "${t.title}" permanently?`)) return;
    try {
      await api.del(`/api/testimonies/${t.id}`);
      setItems((prev) => prev.filter((x) => x.id !== t.id));
      setTotal((prev) => Math.max(0, prev - 1));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not delete.');
    }
  };

  return (
    <div className="flex min-h-screen bg-[#FBF7EE]">
      <Sidebar />
      <div className="flex-1 ml-0 md:ml-64 pt-20 md:pt-8 px-4 md:px-8 pb-8 max-w-3xl mx-auto w-full">
        <Link href="/prayer" className="inline-flex items-center gap-1.5 text-sm text-[#23213A]/60 hover:text-[#23213A] mb-4">
          <ArrowLeft className="w-4 h-4" /> Back to Prayer Wall
        </Link>

        <header className="flex items-start justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#E3A857]/15 flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-[#E3A857]" />
            </div>
            <div>
              <h1 className="font-[family-name:var(--font-display)] text-xl md:text-2xl text-[#23213A]">Testimonies</h1>
              <p className="text-[#23213A]/50 text-sm mt-0.5">"They triumphed by the blood of the Lamb and the word of their testimony." — Rev 12:11</p>
            </div>
          </div>
          {isAuthed && (
            <button
              onClick={() => { setFormOpen((o) => !o); if (formOpen) resetForm(); }}
              className="px-4 py-2.5 rounded-xl bg-[#23213A] text-[#FBF7EE] text-sm font-medium hover:bg-[#171B33] transition whitespace-nowrap"
            >
              {formOpen ? 'Close' : 'Share yours'}
            </button>
          )}
        </header>

        {/* Share form */}
        {formOpen && (
          <form onSubmit={submit} className="bg-white p-4 md:p-6 rounded-2xl border border-[#23213A]/10 shadow-sm mb-8 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-[family-name:var(--font-display)] text-lg text-[#23213A]">
                {editingId ? 'Edit testimony' : 'Share a testimony'}
              </h2>
              {prayerId && (
                <span className="text-xs px-2.5 py-1 rounded-full bg-[#E3A857]/15 text-[#a06a1e] font-medium">Linked to your answered prayer</span>
              )}
            </div>
            {formError && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{formError}</p>}

            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Give it a title, e.g. 'Door opened at the last moment'"
              className="w-full px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857]"
              required
              maxLength={200}
            />
            <textarea
              value={story}
              onChange={(e) => setStory(e.target.value)}
              placeholder="Tell the whole story — what you prayed for, and how God showed up."
              rows={5}
              className="w-full px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857] resize-none"
              required
            />
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setFormCategory(c)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${
                    formCategory === c ? 'bg-[#23213A] text-[#FBF7EE]' : 'bg-[#23213A]/5 text-[#23213A]/60 hover:bg-[#23213A]/10'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>

            {/* optional audio/video witness */}
            <div className="border border-[#23213A]/10 rounded-xl p-4">
              <div className="flex flex-wrap items-center gap-3 mb-3">
                <span className="text-sm font-medium text-[#23213A]/75">Record a video or audio?</span>
                {(['none', 'upload', 'link'] as const).map((m) => (
                  <button
                    type="button"
                    key={m}
                    onClick={() => { setMediaMode(m); setMediaUrl(''); setMediaPublicId(null); }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                      mediaMode === m ? 'bg-[#E3A857] text-[#171B33]' : 'bg-[#23213A]/5 text-[#23213A]/60'
                    } ${m === 'upload' && !cloud_ready ? 'hidden' : ''}`}
                  >
                    {m === 'none' ? 'No media' : m === 'upload' ? 'Upload file' : 'Paste link'}
                  </button>
                ))}
              </div>
              {mediaMode !== 'none' && (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    {(['audio', 'video'] as const).map((t) => (
                      <button
                        type="button"
                        key={t}
                        onClick={() => setMediaType(t)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                          mediaType === t ? 'bg-[#23213A] text-[#FBF7EE]' : 'bg-[#23213A]/5 text-[#23213A]/60'
                        }`}
                      >
                        {t === 'audio' ? 'Audio' : 'Video'}
                      </button>
                    ))}
                  </div>
                  {mediaMode === 'upload' && (
                    uploadProgress !== null ? (
                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-2 rounded-full bg-[#23213A]/10 overflow-hidden">
                          <div className="h-full bg-[#E3A857] transition-all" style={{ width: `${uploadProgress}%` }} />
                        </div>
                        <span className="text-xs text-[#23213A]/60 tabular-nums">{uploadProgress}%</span>
                      </div>
                    ) : (
                      <label className="flex items-center gap-2 px-4 py-3 rounded-lg border border-dashed border-[#23213A]/25 text-sm text-[#23213A]/60 hover:border-[#E3A857] cursor-pointer transition">
                        <Upload className="w-4 h-4" />
                        {mediaUrl ? 'Uploaded ✓ — choose another to replace' : `Choose ${mediaType} file`}
                        <input
                          type="file"
                          accept={mediaType === 'audio' ? 'audio/*' : 'video/*'}
                          className="hidden"
                          onChange={(e) => handleFile(e.target.files?.[0] || null)}
                        />
                      </label>
                    )
                  )}
                  {mediaMode === 'link' && (
                    <input
                      value={mediaUrl}
                      onChange={(e) => setMediaUrl(e.target.value)}
                      placeholder={mediaType === 'audio' ? 'https://…/my-recording.mp3' : 'https://…/my-testimony.mp4'}
                      type="url"
                      className="w-full px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857]"
                    />
                  )}
                </div>
              )}
              {mediaMode === 'none' && !cloud_ready && (
                <p className="text-xs text-[#23213A]/45 flex items-center gap-1">
                  <Link2 className="w-3.5 h-3.5" /> Direct upload is not configured on this server — use "Paste link".
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-[#23213A]/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                  className="rounded border-[#23213A]/20 text-[#E3A857] focus:ring-[#E3A857]"
                />
                Share anonymously
              </label>
              <div className="flex gap-2 w-full sm:w-auto">
                {editingId && (
                  <button type="button" onClick={resetForm} className="px-4 py-2.5 rounded-lg border border-[#23213A]/15 text-sm text-[#23213A]/60 hover:bg-[#23213A]/5">
                    Cancel edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting || uploadProgress !== null}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#23213A] text-[#FBF7EE] text-sm font-medium hover:bg-[#171B33] transition disabled:opacity-50"
                >
                  <Mic2 className="w-4 h-4" />
                  {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Submit testimony'}
                </button>
              </div>
            </div>
            {!editingId && (
              <p className="text-xs text-[#23213A]/45">Testimonies are reviewed by a moderator before they appear on the public feed.</p>
            )}
          </form>
        )}

        {/* Feed controls */}
        <div className="flex flex-wrap items-center gap-2 mb-6">
          <button
            onClick={() => setMineMode(false)}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition ${
              !mineMode ? 'bg-[#23213A] text-[#FBF7EE]' : 'bg-white text-[#23213A]/60 border border-[#23213A]/10'
            }`}
          >
            Community
          </button>
          {isAuthed && (
            <button
              onClick={() => setMineMode(true)}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition ${
                mineMode ? 'bg-[#23213A] text-[#FBF7EE]' : 'bg-white text-[#23213A]/60 border border-[#23213A]/10'
              }`}
            >
              Mine
            </button>
          )}
          {!mineMode &&
            CATEGORIES.map((c) => (
              <button
                key={c}
                onClick={() => setCategory(category === c ? null : c)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${
                  category === c ? 'bg-[#E3A857] text-[#171B33]' : 'bg-white text-[#23213A]/55 border border-[#23213A]/10 hover:border-[#E3A857]/50'
                }`}
              >
                {c}
              </button>
            ))}
        </div>

        {feedError ? (
          <div className="bg-white p-6 rounded-2xl border border-[#23213A]/10 text-center">
            <p className="text-[#23213A]/60 text-sm mb-3">{feedError}</p>
            <button onClick={() => fetchFeed(1)} className="px-4 py-2 rounded-lg bg-[#23213A] text-[#FBF7EE] text-sm">Retry</button>
          </div>
        ) : loading && items.length === 0 ? (
          <div className="flex items-center justify-center h-48">
            <div className="w-8 h-8 border-2 border-[#23213A]/20 border-t-[#23213A] rounded-full animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <div className="bg-white p-8 md:p-12 rounded-2xl border border-[#23213A]/10 text-center">
            <Sparkles className="w-12 h-12 text-[#23213A]/20 mx-auto mb-4" strokeWidth={1.5} />
            <p className="text-[#23213A]/50">
              {mineMode ? 'You have not shared any testimonies yet.' : 'No testimonies in this category yet. Be the first to praise God publicly!'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((t) => (
              <article key={t.id} className="bg-white p-4 md:p-6 rounded-2xl border border-[#23213A]/10 shadow-sm">
                <div className="flex items-center gap-2 flex-wrap mb-2">
                  <span className="px-2.5 py-1 rounded-full bg-[#E3A857]/15 text-[#a06a1e] text-xs font-semibold">{t.category}</span>
                  {!t.is_approved && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#23213A]/5 text-[#23213A]/50 text-xs font-medium">
                      <Clock className="w-3 h-3" /> Awaiting review
                    </span>
                  )}
                  {t.prayer_id && (
                    <Link href="/prayer" className="text-xs text-[#23213A]/45 hover:text-[#E3A857] underline-offset-2 hover:underline">
                      from answered prayer
                    </Link>
                  )}
                </div>
                <h3 className="font-[family-name:var(--font-display)] text-lg text-[#23213A]">{t.title}</h3>
                <p className="text-sm text-[#23213A]/75 leading-relaxed mt-1.5 whitespace-pre-line">{t.story}</p>
                {t.media_url && (
                  t.media_type === 'video' ? (
                    <video src={t.media_url} controls preload="metadata" className="w-full rounded-xl mt-3 max-h-96 bg-black" />
                  ) : (
                    <audio src={t.media_url} controls preload="metadata" className="w-full mt-3" />
                  )
                )}
                <div className="flex items-center justify-between mt-4 pt-3 border-t border-[#23213A]/5">
                  <span className="text-xs text-[#23213A]/40">
                    {t.author} • {t.created_at ? new Date(t.created_at).toLocaleDateString() : ''}
                  </span>
                  {t.is_mine && (
                    <div className="flex items-center gap-1">
                      <button onClick={() => startEdit(t)} className="p-2 rounded-lg text-[#23213A]/40 hover:text-[#23213A] hover:bg-[#23213A]/5 transition" aria-label="Edit testimony">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button onClick={() => remove(t)} className="p-2 rounded-lg text-[#23213A]/40 hover:text-red-600 hover:bg-red-50 transition" aria-label="Delete testimony">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </article>
            ))}
            {items.length < total && (
              <div className="text-center pt-2">
                <button
                  onClick={() => fetchFeed(page + 1, true)}
                  disabled={loading}
                  className="px-5 py-2.5 rounded-xl border border-[#23213A]/20 text-sm font-medium text-[#23213A] hover:bg-[#23213A]/5 transition disabled:opacity-50"
                >
                  {loading ? 'Loading…' : `Load more (${total - items.length} remaining)`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
