'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import Sidebar from '@/components/Sidebar';
import { Sunrise, Mic, ShieldAlert, Video, Lightbulb, Heart, Users, Sparkles, Music, Upload, Link2, CheckCircle2, XCircle, Clock } from 'lucide-react';
import { API_URL } from '@/lib/api';

export default function AdminDashboard() {
  const [checking, setChecking] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [tab, setTab] = useState<'devotions' | 'series' | 'sermons' | 'facts' | 'prayers' | 'testimonies' | 'music' | 'users'>('devotions');
  const router = useRouter();

  const [devotions, setDevotions] = useState<any[]>([]);
  const [series, setSeries] = useState<any[]>([]);
  const [facts, setFacts] = useState<any[]>([]);
  const [prayers, setPrayers] = useState<any[]>([]);
  const [testimonies, setTestimonies] = useState<any[]>([]);
  const [songs, setSongs] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [userCount, setUserCount] = useState(0);

  const [devForm, setDevForm] = useState({ title: '', date: '', bible_reference: '', content: '', author: '', is_published: true });
  const [seriesForm, setSeriesForm] = useState({ title: '', description: '', speaker_name: '', thumbnail_url: '' });
  const [sermonForm, setSermonForm] = useState({ title: '', description: '', speaker_name: '', video_url: '', bible_passage: '', video_source: 'url', video_public_id: null as string | null, duration_seconds: null as number | null });
  const [sermonMediaMode, setSermonMediaMode] = useState<'link' | 'upload'>('link');
  const [sermonUploadProgress, setSermonUploadProgress] = useState<number | null>(null);
  const [cloudReady, setCloudReady] = useState(false);
  const [factForm, setFactForm] = useState({ title: '', category: '', content: '', bible_reference: '', difficulty_level: 'Beginner' });
  
  const [selectedSeriesId, setSelectedSeriesId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');

  // 1. Check Admin Status & Load Data
  useEffect(() => {
    const check = async () => {
      try {
        const user = await api.get('/users/me');
        if (!user.is_admin) { router.replace('/dashboard'); return; }
        setAllowed(true);
        loadData();
      } catch { 
        router.replace('/'); 
      } finally { 
        setChecking(false); 
      }
    };
    check();
    fetch(`${API_URL}/api/media/status`)
      .then((r) => (r.ok ? r.json() : { configured: false }))
      .then((d: { configured: boolean }) => setCloudReady(d.configured))
      .catch(() => setCloudReady(false));
  }, [router]);

  // 2. Load All Data (FIXED ENDPOINTS)
  const loadData = async () => {
    try {
      const [devs, ser, factsData, prayersData, testimoniesData, songsData, usersData] = await Promise.all([
        api.get('/api/admin/devotions').catch(() => ({ items: [] })),
        api.get('/api/admin/sermon-series').catch(() => ({ items: [] })),
        api.get('/api/facts').catch(() => ({ items: [] })),
        api.get('/api/admin/prayer-requests').catch(() => ({ items: [] })),
        api.get('/api/admin/testimonies?page_size=100').catch(() => ({ items: [] })),
        api.get('/api/admin/songs?page_size=100').catch(() => ({ items: [] })),
        api.get('/api/admin/users').catch(() => ({ users: [], total_count: 0 }))
      ]);
      setDevotions(devs?.items || []);
      setSeries(ser?.items || []);
      setFacts(factsData?.items || []);
      setPrayers(prayersData?.items || []);
      setTestimonies(testimoniesData?.items || []);
      setSongs(songsData?.items || []);
      setUsers(usersData?.users || []);
      setUserCount(usersData?.total_count || 0);
    } catch (err) {
      console.error("Failed to load admin data", err);
    }
  };

  // 3. Submit Handlers (FIXED ENDPOINTS)
  const submitDevotion = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true); setMessage('');
    try {
      await api.post('/api/admin/devotions', devForm);
      setMessage('Devotion created successfully!');
      setDevForm({ title: '', date: '', bible_reference: '', content: '', author: '', is_published: true });
      loadData();
    } catch { setMessage('Failed to create devotion.'); } 
    finally { setSubmitting(false); }
  };

  const submitSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true); setMessage('');
    try {
      await api.post('/api/admin/sermon-series', seriesForm);
      setMessage('Series created successfully!');
      setSeriesForm({ title: '', description: '', speaker_name: '', thumbnail_url: '' });
      loadData();
    } catch { setMessage('Failed to create series.'); } 
    finally { setSubmitting(false); }
  };

  const submitSermon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sermonMediaMode === 'link' && !sermonForm.video_url.trim()) {
      setMessage('Paste a video URL or switch to "Upload file".');
      return;
    }
    setSubmitting(true); setMessage('');
    const targetSeriesId = selectedSeriesId || 1; // Defaults to 1 if not specified
    try {
      // Backend requires series_id in the URL path; admin uploads auto-approve
      await api.post(`/api/admin/sermon-series/${targetSeriesId}/sermons`, {
        ...sermonForm,
        video_source: sermonMediaMode === 'upload' ? 'cloudinary' : 'url',
      });
      setMessage('Sermon created successfully!');
      setSermonForm({ title: '', description: '', speaker_name: '', video_url: '', bible_passage: '', video_source: 'url', video_public_id: null, duration_seconds: null });
      setSermonMediaMode('link');
      loadData();
    } catch { setMessage('Failed to create sermon. Ensure Series ID is correct.'); } 
    finally { setSubmitting(false); }
  };

  const handleSermonFile = async (file: File | null) => {
    if (!file) return;
    setSermonUploadProgress(0); setMessage('');
    try {
      const res = await api.uploadWithProgress('/api/media/upload?kind=video', file, (pct) => setSermonUploadProgress(pct));
      setSermonForm((prev) => ({
        ...prev,
        video_url: res.secure_url,
        video_public_id: res.public_id,
        duration_seconds: typeof res.duration === 'number' ? Math.round(res.duration) : null,
      }));
      setSermonUploadProgress(null);
      setMessage('Video uploaded to Cloudinary ✓');
    } catch (err) {
      setSermonUploadProgress(null);
      setMessage(err instanceof Error ? err.message : 'Video upload failed');
    }
  };

  const moderateTestimony = async (id: number, approved: boolean) => {
    try {
      await api.patch(`/api/admin/testimonies/${id}/moderate?approved=${approved}`, {});
      setTestimonies((prev) => prev.map((t) => (t.id === id ? { ...t, is_approved: approved } : t)));
    } catch { setMessage('Moderation action failed.'); }
  };

  const moderateSong = async (id: number, approved: boolean) => {
    try {
      await api.patch(`/api/admin/songs/${id}/moderate?approved=${approved}`, {});
      setSongs((prev) => prev.map((s) => (s.id === id ? { ...s, is_approved: approved } : s)));
    } catch { setMessage('Moderation action failed.'); }
  };

  const adminDeleteTestimony = async (id: number) => {
    if (!confirm('Delete this testimony permanently?')) return;
    try {
      await api.del(`/api/testimonies/${id}`);
      setTestimonies((prev) => prev.filter((t) => t.id !== id));
    } catch { setMessage('Delete failed.'); }
  };

  const adminDeleteSong = async (id: number) => {
    if (!confirm('Delete this song permanently?')) return;
    try {
      await api.del(`/api/music/${id}`);
      setSongs((prev) => prev.filter((s) => s.id !== id));
    } catch { setMessage('Delete failed.'); }
  };

  const submitFact = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true); setMessage('');
    try {
      await api.post('/api/admin/facts', factForm);
      setMessage('Fact created successfully!');
      setFactForm({ title: '', category: '', content: '', bible_reference: '', difficulty_level: 'Beginner' });
      loadData();
    } catch { setMessage('Failed to create fact.'); } 
    finally { setSubmitting(false); }
  };

  // 4. Impersonation (NOW FULLY WORKING & TYPE-SAFE)
  const handleImpersonate = async (userId: number) => {
    try {
      // Added {} as the second argument to satisfy the api.post type signature
      const res = await api.post(`/api/admin/impersonate/${userId}`, {});
      
      // Save the new token and redirect to dashboard as that user
      localStorage.setItem('token', res.access_token);
      router.push('/dashboard');
    } catch {
      setMessage('Failed to impersonate user.');
    }
  };

  if (checking) return (
    <div className="flex items-center justify-center min-h-screen bg-[#FBF7EE]">
      <div className="w-8 h-8 border-2 border-[#23213A]/20 border-t-[#23213A] rounded-full animate-spin" />
    </div>
  );

  if (!allowed) return null;

  return (
    <div className="flex bg-[#FBF7EE] min-h-screen">
      {/* Sidebar owns its own mobile drawer + hamburger; wrapping it in a
          second drawer here rendered two overlapping sidebars on phones. */}
      <Sidebar />

      {/* Main Content */}
      <div className="flex-1 min-w-0 ml-0 md:ml-64 transition-all duration-300">
        <div className="p-4 pt-20 md:p-8 md:pt-8 max-w-5xl mx-auto">
          {/* Desktop Header */}
          <header className="hidden md:flex items-center gap-3 mb-8">
            <ShieldAlert className="w-6 h-6 text-[#E3A857]" strokeWidth={1.5} />
            <div>
              <h1 className="font-[family-name:var(--font-display)] text-3xl text-[#23213A]">Admin Dashboard</h1>
              <p className="text-[#23213A]/50">Manage content and community.</p>
            </div>
          </header>

          {/* Mobile header (title only; navigation lives in the Sidebar top bar) */}
          <header className="flex md:hidden items-center gap-2 mb-4">
            <ShieldAlert className="w-5 h-5 text-[#E3A857]" strokeWidth={1.5} />
            <h1 className="font-[family-name:var(--font-display)] text-xl text-[#23213A]">Admin Dashboard</h1>
          </header>

          {/* Tabs */}
          <div className="flex gap-2 mb-8 border-b border-[#23213A]/10 overflow-x-auto pb-2 -mx-1 px-1 snap-x snap-mandatory scrollbar-hide">
            {(['devotions', 'series', 'sermons', 'facts', 'prayers', 'testimonies', 'music', 'users'] as const).map((t) => (
              <button 
                key={t}
                onClick={() => setTab(t)} 
                className={`flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 transition whitespace-nowrap snap-start capitalize ${tab === t ? 'border-[#E3A857] text-[#23213A]' : 'border-transparent text-[#23213A]/60'}`}
              >
                {t === 'devotions' && <Sunrise className="w-4 h-4" />}
                {t === 'series' && <Mic className="w-4 h-4" />}
                {t === 'sermons' && <Video className="w-4 h-4" />}
                {t === 'facts' && <Lightbulb className="w-4 h-4" />}
                {t === 'prayers' && <Heart className="w-4 h-4" />}
                {t === 'testimonies' && <Sparkles className="w-4 h-4" />}
                {t === 'music' && <Music className="w-4 h-4" />}
                {t === 'users' && <Users className="w-4 h-4" />}
                {t} {(t === 'users' && `(${userCount})`) || (t === 'testimonies' && `(${testimonies.filter((x) => !x.is_approved).length})`) || (t === 'music' && `(${songs.filter((x) => !x.is_approved).length})`)}
              </button>
            ))}
          </div>

          {message && (
            <p className="text-sm text-[#23213A]/70 bg-[#E3A857]/10 border border-[#E3A857]/20 rounded-xl px-4 py-3 mb-6">
              {message}
            </p>
          )}

          {/* DEVOTIONS TAB */}
          {tab === 'devotions' && (
            <>
              <form onSubmit={submitDevotion} className="bg-white p-5 md:p-6 rounded-2xl border border-[#23213A]/10 mb-8 space-y-5">
                <h2 className="font-[family-name:var(--font-display)] text-xl text-[#23213A]">New Devotion</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <input required placeholder="Title" value={devForm.title} onChange={(e) => setDevForm({ ...devForm, title: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
                  <input required type="date" value={devForm.date} onChange={(e) => setDevForm({ ...devForm, date: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
                  <input required placeholder="Bible reference" value={devForm.bible_reference} onChange={(e) => setDevForm({ ...devForm, bible_reference: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm md:col-span-2" />
                  <input required placeholder="Author" value={devForm.author} onChange={(e) => setDevForm({ ...devForm, author: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
                </div>
                <textarea required placeholder="Content" value={devForm.content} onChange={(e) => setDevForm({ ...devForm, content: e.target.value })} rows={6} className="w-full px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
                <button type="submit" disabled={submitting} className="w-full md:w-auto px-8 py-3 rounded-xl bg-[#23213A] text-[#FBF7EE] font-medium disabled:opacity-50">
                  {submitting ? 'Publishing…' : 'Create Devotion'}
                </button>
              </form>
              <div className="bg-white rounded-2xl border border-[#23213A]/10 overflow-hidden">
                {devotions.map((d: any) => (
                  <div key={d.id} className="p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between border-b border-[#23213A]/5 last:border-0 gap-3">
                    <div>
                      <p className="font-medium text-[#23213A]">{d.title}</p>
                      <p className="text-sm text-[#23213A]/50">{d.bible_reference}</p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* SERIES TAB */}
          {tab === 'series' && (
            <form onSubmit={submitSeries} className="bg-white p-5 md:p-6 rounded-2xl border border-[#23213A]/10 space-y-5">
              <h2 className="font-[family-name:var(--font-display)] text-xl text-[#23213A]">New Series</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <input required placeholder="Title" value={seriesForm.title} onChange={(e) => setSeriesForm({ ...seriesForm, title: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
                <input required placeholder="Speaker Name" value={seriesForm.speaker_name} onChange={(e) => setSeriesForm({ ...seriesForm, speaker_name: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
                <input required placeholder="Thumbnail URL" value={seriesForm.thumbnail_url} onChange={(e) => setSeriesForm({ ...seriesForm, thumbnail_url: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm md:col-span-2" />
              </div>
              <textarea required placeholder="Description" value={seriesForm.description} onChange={(e) => setSeriesForm({ ...seriesForm, description: e.target.value })} rows={4} className="w-full px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
              <button type="submit" disabled={submitting} className="w-full md:w-auto px-8 py-3 rounded-xl bg-[#23213A] text-[#FBF7EE] font-medium disabled:opacity-50">
                {submitting ? 'Publishing…' : 'Create Series'}
              </button>
            </form>
          )}

          {/* SERMONS TAB */}
          {tab === 'sermons' && (
            <form onSubmit={submitSermon} className="bg-white p-5 md:p-6 rounded-2xl border border-[#23213A]/10 space-y-5">
              <h2 className="font-[family-name:var(--font-display)] text-xl text-[#23213A]">New Sermon</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Added Series ID input so backend knows where to attach the sermon */}
                <input 
                  required 
                  type="number" 
                  placeholder="Series ID (e.g., 1)" 
                  value={selectedSeriesId || ''} 
                  onChange={(e) => setSelectedSeriesId(parseInt(e.target.value))} 
                  className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" 
                />
                <input required placeholder="Title" value={sermonForm.title} onChange={(e) => setSermonForm({ ...sermonForm, title: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
                <input required placeholder="Speaker Name" value={sermonForm.speaker_name} onChange={(e) => setSermonForm({ ...sermonForm, speaker_name: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
                <input required placeholder="Bible Passage" value={sermonForm.bible_passage} onChange={(e) => setSermonForm({ ...sermonForm, bible_passage: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm md:col-span-2" />
              </div>

              {/* Video source: upload to Cloudinary or paste a link */}
              <div className="border border-[#23213A]/10 rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium text-[#23213A]/75">Sermon video *</span>
                  <button type="button" onClick={() => setSermonMediaMode('link')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${sermonMediaMode === 'link' ? 'bg-[#23213A] text-[#FBF7EE]' : 'bg-[#23213A]/5 text-[#23213A]/60'}`}>
                    <Link2 className="w-3.5 h-3.5" /> Paste link
                  </button>
                  {cloudReady && (
                    <button type="button" onClick={() => setSermonMediaMode('upload')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${sermonMediaMode === 'upload' ? 'bg-[#23213A] text-[#FBF7EE]' : 'bg-[#23213A]/5 text-[#23213A]/60'}`}>
                      <Upload className="w-3.5 h-3.5" /> Upload file
                    </button>
                  )}
                </div>
                {sermonMediaMode === 'upload' && (
                  sermonUploadProgress !== null ? (
                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-2 rounded-full bg-[#23213A]/10 overflow-hidden">
                        <div className="h-full bg-[#E3A857] transition-all" style={{ width: `${sermonUploadProgress}%` }} />
                      </div>
                      <span className="text-xs text-[#23213A]/60 tabular-nums">{sermonUploadProgress}%</span>
                    </div>
                  ) : (
                    <label className="flex items-center gap-2 px-4 py-3 rounded-lg border border-dashed border-[#23213A]/25 text-sm text-[#23213A]/60 hover:border-[#E3A857] cursor-pointer transition">
                      <Upload className="w-4 h-4" />
                      {sermonForm.video_public_id ? 'Uploaded ✓ — choose another to replace' : 'Choose sermon video (mp4, mov… up to 100 MB)'}
                      <input type="file" accept="video/*" className="hidden" onChange={(e) => handleSermonFile(e.target.files?.[0] || null)} />
                    </label>
                  )
                )}
                <input
                  required={sermonMediaMode === 'link'}
                  placeholder={sermonMediaMode === 'upload' ? 'Cloudinary URL (filled automatically after upload)' : 'YouTube / Vimeo / direct video URL *'}
                  value={sermonForm.video_url}
                  onChange={(e) => { setSermonForm({ ...sermonForm, video_url: e.target.value }); setSermonForm((prev) => ({ ...prev, video_public_id: null })); }}
                  type="url"
                  className="w-full px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm"
                />
              </div>
              <textarea required placeholder="Description" value={sermonForm.description} onChange={(e) => setSermonForm({ ...sermonForm, description: e.target.value })} rows={4} className="w-full px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
              <button type="submit" disabled={submitting} className="w-full md:w-auto px-8 py-3 rounded-xl bg-[#23213A] text-[#FBF7EE] font-medium disabled:opacity-50">
                {submitting ? 'Publishing…' : 'Create Sermon'}
              </button>
            </form>
          )}

          {/* FACTS TAB */}
          {tab === 'facts' && (
            <form onSubmit={submitFact} className="bg-white p-5 md:p-6 rounded-2xl border border-[#23213A]/10 space-y-5">
              <h2 className="font-[family-name:var(--font-display)] text-xl text-[#23213A]">New Bible Fact</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <input required placeholder="Title" value={factForm.title} onChange={(e) => setFactForm({ ...factForm, title: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
                <input required placeholder="Category" value={factForm.category} onChange={(e) => setFactForm({ ...factForm, category: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
                <input required placeholder="Bible Reference" value={factForm.bible_reference} onChange={(e) => setFactForm({ ...factForm, bible_reference: e.target.value })} className="px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm md:col-span-2" />
              </div>
              <textarea required placeholder="Content" value={factForm.content} onChange={(e) => setFactForm({ ...factForm, content: e.target.value })} rows={4} className="w-full px-4 py-3 rounded-xl border border-[#23213A]/15 text-sm" />
              <button type="submit" disabled={submitting} className="w-full md:w-auto px-8 py-3 rounded-xl bg-[#23213A] text-[#FBF7EE] font-medium disabled:opacity-50">
                {submitting ? 'Publishing…' : 'Create Fact'}
              </button>
            </form>
          )}

          {/* TESTIMONIES TAB */}
          {tab === 'testimonies' && (
            <div className="bg-white rounded-2xl border border-[#23213A]/10 overflow-hidden">
              <div className="p-4 md:p-6 border-b border-[#23213A]/5 bg-[#FBF7EE] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <h3 className="font-semibold text-[#23213A]">Testimonies</h3>
                <span className="text-sm text-[#23213A]/60">{testimonies.filter((x) => !x.is_approved).length} awaiting review</span>
              </div>
              {testimonies.length === 0 ? (
                <p className="p-8 text-center text-[#23213A]/50 text-sm">No testimonies submitted yet.</p>
              ) : (
                <ul className="divide-y divide-[#23213A]/5">
                  {testimonies.map((t: any) => (
                    <li key={t.id} className="p-4 md:p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-[#23213A]">
                          {t.title}
                          {t.is_approved ? (
                            <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full ml-2">published</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs bg-[#E3A857]/20 text-[#a06a1e] px-2 py-0.5 rounded-full ml-2"><Clock className="w-3 h-3" />pending</span>
                          )}
                          <span className="text-xs bg-[#23213A]/5 text-[#23213A]/55 px-2 py-0.5 rounded-full ml-2">{t.category}</span>
                        </p>
                        <p className="text-sm text-[#23213A]/60 mt-1 line-clamp-2">{t.story}</p>
                        <p className="text-xs text-[#23213A]/40 mt-1">{t.author} • {t.created_at ? new Date(t.created_at).toLocaleDateString() : ''}{t.media_url ? ' • has media' : ''}</p>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button onClick={() => moderateTestimony(t.id, !t.is_approved)}
                          className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition ${
                            t.is_approved ? 'border border-[#23213A]/15 text-[#23213A]/60 hover:bg-[#23213A]/5' : 'bg-[#E3A857] text-[#171B33] hover:bg-[#E3A857]/85'
                          }`}>
                          {t.is_approved ? <><XCircle className="w-4 h-4" /> Unpublish</> : <><CheckCircle2 className="w-4 h-4" /> Approve</>}
                        </button>
                        <button onClick={() => adminDeleteTestimony(t.id)}
                          className="p-2.5 rounded-xl text-[#23213A]/40 hover:text-red-600 hover:bg-red-50 transition" aria-label="Delete testimony">
                          <XCircle className="w-4 h-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* MUSIC TAB */}
          {tab === 'music' && (
            <div className="bg-white rounded-2xl border border-[#23213A]/10 overflow-hidden">
              <div className="p-4 md:p-6 border-b border-[#23213A]/5 bg-[#FBF7EE] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <h3 className="font-semibold text-[#23213A]">Worship Songs</h3>
                <span className="text-sm text-[#23213A]/60">{songs.filter((x) => !x.is_approved).length} awaiting review</span>
              </div>
              {songs.length === 0 ? (
                <p className="p-8 text-center text-[#23213A]/50 text-sm">No songs uploaded yet.</p>
              ) : (
                <ul className="divide-y divide-[#23213A]/5">
                  {songs.map((s: any) => (
                    <li key={s.id} className="p-4 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-[#23213A] truncate">
                          {s.title}
                          {s.is_approved ? (
                            <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full ml-2">published</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs bg-[#E3A857]/20 text-[#a06a1e] px-2 py-0.5 rounded-full ml-2"><Clock className="w-3 h-3" />pending</span>
                          )}
                          <span className="text-xs bg-[#23213A]/5 text-[#23213A]/55 px-2 py-0.5 rounded-full ml-2">{s.genre}</span>
                        </p>
                        <p className="text-sm text-[#23213A]/55 mt-1 truncate">{s.artist} • shared by {s.uploader} • {s.play_count} plays</p>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <audio src={s.audio_url} controls preload="none" className="h-9 w-40 hidden sm:block" />
                        <button onClick={() => moderateSong(s.id, !s.is_approved)}
                          className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition ${
                            s.is_approved ? 'border border-[#23213A]/15 text-[#23213A]/60 hover:bg-[#23213A]/5' : 'bg-[#E3A857] text-[#171B33] hover:bg-[#E3A857]/85'
                          }`}>
                          {s.is_approved ? <><XCircle className="w-4 h-4" /> Unpublish</> : <><CheckCircle2 className="w-4 h-4" /> Approve</>}
                        </button>
                        <button onClick={() => adminDeleteSong(s.id)}
                          className="p-2.5 rounded-xl text-[#23213A]/40 hover:text-red-600 hover:bg-red-50 transition" aria-label="Delete song">
                          <XCircle className="w-4 h-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* USERS TAB */}
          {tab === 'users' && (
            <div className="bg-white rounded-2xl border border-[#23213A]/10 overflow-hidden">
              <div className="p-4 md:p-6 border-b border-[#23213A]/5 bg-[#FBF7EE] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <h3 className="font-semibold text-[#23213A]">Registered Users</h3>
                <span className="text-sm text-[#23213A]/60">Total: {userCount}</span>
              </div>
              <ul className="divide-y divide-[#23213A]/5">
                {users.map((u: any) => (
                  <li key={u.id} className="p-4 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FBF7EE]">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-[#23213A] truncate">
                        {u.username}
                        {u.is_admin && <span className="text-xs bg-[#E3A857]/20 text-[#E3A857] px-2.5 py-1 rounded-full ml-2">Admin</span>}
                      </p>
                      <p className="text-sm text-[#23213A]/50 mt-1 break-all">
                        {u.email} • {u.faith_journey_stage || 'No stage'} • Streak: {u.streak_count || 0}
                      </p>
                    </div>
                    {!u.is_admin && (
                      <button 
                        onClick={() => handleImpersonate(u.id)}
                        className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#23213A] text-[#FBF7EE] text-sm font-medium hover:bg-[#171B33] transition"
                      >
                        View as User
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}