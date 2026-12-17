'use client';
/* Testimonies — public feed of approved stories + a share form (optionally
   with audio/video). Prefilled from an answered prayer via ?prayer_id&title&story. */
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PageShell, PageHeader, Card, Field, inputCls, textareaCls, btn, Chip, Badge, Alert, EmptyState } from '@/components/ui';
import { api, API_URL } from '@/lib/api';
import { Sparkles, Upload, Link2, Clock, Pencil, Trash2, Mic2 } from 'lucide-react';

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

// Long stories are clamped with a "Read more" toggle so the feed stays scannable.
function StoryText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 420 || text.split('\n').length > 6;
  return (
    <div className="mt-1.5">
      <p className={`text-sm text-ink/75 leading-relaxed whitespace-pre-line ${long && !open ? 'line-clamp-6' : ''}`}>{text}</p>
      {long && (
        <button onClick={() => setOpen((o) => !o)} className="mt-1 text-xs font-medium text-gold-deep hover:underline">
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
}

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
    if (mediaMode !== 'none' && !mediaUrl.trim()) {
      setFormError(mediaMode === 'upload' ? 'Finish uploading your file, or choose "No media".' : 'Paste the media link, or choose "No media".');
      setSubmitting(false);
      return;
    }
    const hasMedia = mediaMode !== 'none' && !!mediaUrl.trim();
    const payload = {
      title: title.trim(),
      story,
      category: formCategory,
      is_anonymous: isAnonymous,
      media_url: hasMedia ? mediaUrl.trim() : null,
      media_public_id: mediaMode === 'upload' ? mediaPublicId : null,
      media_type: hasMedia ? mediaType : null,
      prayer_id: prayerId,
    };
    try {
      if (editingId) {
        // media_url "" removes media; edits used to drop media changes entirely
        await api.patch(`/api/testimonies/${editingId}`, { ...payload, media_url: hasMedia ? payload.media_url : '' });
      } else {
        await api.post('/api/testimonies', payload);
      }
      resetForm();
      setFormOpen(false);
      // show the pending item right away (the old code re-fetched the Community feed by mistake)
      if (mineMode) fetchFeed(1);
      else setMineMode(true);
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
    <PageShell width="md">
      <PageHeader
        back={{ href: '/prayer', label: 'Back to Prayer Wall' }}
        eyebrow="Community"
        title="Testimonies"
        subtitle={'"They triumphed by the blood of the Lamb and the word of their testimony." — Rev 12:11'}
        actions={isAuthed ? (
          <button onClick={() => { setFormOpen((o) => !o); if (formOpen) resetForm(); }} className={btn('primary', 'px-4 py-2.5')}>
            {formOpen ? 'Close' : 'Share yours'}
          </button>
        ) : undefined}
      />

      {/* Share form */}
      {formOpen && (
        <Card className="p-4 md:p-6 mb-8">
          <form onSubmit={submit} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg text-ink">{editingId ? 'Edit testimony' : 'Share a testimony'}</h2>
              {prayerId && <Badge tone="gold">Linked to your answered prayer</Badge>}
            </div>
            {formError && <Alert tone="red">{formError}</Alert>}

            <Field label="Title" required>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Door opened at the last moment"
                className={inputCls}
                required
                maxLength={200}
              />
            </Field>
            <Field label="The story" required>
              <textarea
                value={story}
                onChange={(e) => setStory(e.target.value)}
                placeholder="Tell the whole story — what you prayed for, and how God showed up."
                rows={5}
                className={`${textareaCls} resize-none`}
                required
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <Chip key={c} label={c} active={formCategory === c} onClick={() => setFormCategory(c)} />
              ))}
            </div>

            {/* optional audio/video witness */}
            <div className="border border-ink/10 rounded-xl p-4">
              <div className="flex flex-wrap items-center gap-3 mb-3">
                <span className="text-sm font-medium text-ink/75">Record a video or audio?</span>
                {(['none', 'upload', 'link'] as const).map((m) => (
                  <button
                    type="button"
                    key={m}
                    onClick={() => { setMediaMode(m); setMediaUrl(''); setMediaPublicId(null); }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                      mediaMode === m ? 'bg-gold text-night' : 'bg-ink/5 text-ink/60'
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
                          mediaType === t ? 'bg-ink text-cream' : 'bg-ink/5 text-ink/60'
                        }`}
                      >
                        {t === 'audio' ? 'Audio' : 'Video'}
                      </button>
                    ))}
                  </div>
                  {mediaMode === 'upload' && (
                    uploadProgress !== null ? (
                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-2 rounded-full bg-ink/10 overflow-hidden">
                          <div className="h-full bg-gold transition-all" style={{ width: `${uploadProgress}%` }} />
                        </div>
                        <span className="text-xs text-ink/60 tabular-nums">{uploadProgress}%</span>
                      </div>
                    ) : (
                      <label className="flex items-center gap-2 px-4 py-3 rounded-lg border border-dashed border-ink/25 text-sm text-ink/60 hover:border-gold cursor-pointer transition">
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
                      className={inputCls}
                    />
                  )}
                </div>
              )}
              {mediaMode === 'none' && !cloud_ready && (
                <p className="text-xs text-ink/45 flex items-center gap-1">
                  <Link2 className="w-3.5 h-3.5" /> Direct upload is not configured on this server — use "Paste link".
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-ink/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                  className="rounded border-ink/20 text-gold focus:ring-gold"
                />
                Share anonymously
              </label>
              <div className="flex gap-2 w-full sm:w-auto">
                {editingId && (
                  <button type="button" onClick={() => { resetForm(); setFormOpen(false); }} className={btn('secondary', 'px-4 py-2.5')}>
                    Cancel edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting || uploadProgress !== null}
                  className={btn('primary', 'flex-1 sm:flex-none px-5 py-2.5')}
                >
                  <Mic2 className="w-4 h-4" />
                  {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Submit testimony'}
                </button>
              </div>
            </div>
            <p className="text-xs text-ink/45">
              {editingId
                ? 'Saving changes sends your testimony back to a moderator, so it leaves the public feed until it is approved again.'
                : 'Testimonies are reviewed by a moderator before they appear on the public feed.'}
            </p>
          </form>
        </Card>
      )}

      {/* Feed controls */}
      <div className="flex flex-wrap items-center gap-2 mb-6">
        <button
          onClick={() => setMineMode(false)}
          className={`px-4 py-2 rounded-xl text-sm font-medium transition ${
            !mineMode ? 'bg-ink text-cream' : 'bg-white text-ink/60 border border-ink/10'
          }`}
        >
          Community
        </button>
        {isAuthed && (
          <button
            onClick={() => setMineMode(true)}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition ${
              mineMode ? 'bg-ink text-cream' : 'bg-white text-ink/60 border border-ink/10'
            }`}
          >
            Mine
          </button>
        )}
        {!mineMode && CATEGORIES.map((c) => <Chip key={c} label={c} active={category === c} onClick={() => setCategory(category === c ? null : c)} />)}
      </div>

      {feedError ? (
        <Card className="p-6 text-center">
          <p className="text-ink/60 text-sm mb-3">{feedError}</p>
          <button onClick={() => fetchFeed(1)} className={btn('primary', 'px-4 py-2')}>Retry</button>
        </Card>
      ) : loading && items.length === 0 ? (
        <div className="flex items-center justify-center h-48">
          <div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No testimonies yet"
          message={mineMode ? 'You have not shared any testimonies yet.' : 'No testimonies in this category yet. Be the first to praise God publicly!'}
        />
      ) : (
        <div className="space-y-4">
          {items.map((t) => (
            <Card as="article" key={t.id} className="p-4 md:p-6">
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <Badge tone="gold">{t.category}</Badge>
                {!t.is_approved && <Badge tone="neutral"><Clock className="w-3 h-3" /> Awaiting review</Badge>}
                {t.prayer_id && (
                  <Link href="/prayer" className="text-xs text-ink/45 hover:text-gold underline-offset-2 hover:underline">
                    from answered prayer
                  </Link>
                )}
              </div>
              <h3 className="font-display text-lg text-ink">{t.title}</h3>
              <StoryText text={t.story} />
              {t.media_url && (
                t.media_type === 'video' ? (
                  <video src={t.media_url} controls preload="metadata" className="w-full rounded-xl mt-3 max-h-96 bg-black" />
                ) : (
                  <audio src={t.media_url} controls preload="metadata" className="w-full mt-3" />
                )
              )}
              <div className="flex items-center justify-between mt-4 pt-3 border-t border-ink/5">
                <span className="text-xs text-ink/40">
                  {t.is_mine && t.is_anonymous ? `${t.author} (shared anonymously)` : t.author} • {t.created_at ? new Date(t.created_at).toLocaleDateString() : ''}
                </span>
                {t.is_mine && (
                  <div className="flex items-center gap-1">
                    <button onClick={() => startEdit(t)} className="p-2 rounded-lg text-ink/40 hover:text-ink hover:bg-ink/5 transition" aria-label="Edit testimony">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button onClick={() => remove(t)} className="p-2 rounded-lg text-ink/40 hover:text-red-600 hover:bg-red-50 transition" aria-label="Delete testimony">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </Card>
          ))}
          {items.length < total && (
            <div className="text-center pt-2">
              <button onClick={() => fetchFeed(page + 1, true)} disabled={loading} className={btn('secondary', 'px-5 py-2.5')}>
                {loading ? 'Loading…' : `Load more (${total - items.length} remaining)`}
              </button>
            </div>
          )}
        </div>
      )}
    </PageShell>
  );
}
