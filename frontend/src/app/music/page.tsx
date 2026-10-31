'use client';
/* Worship Music — Third-Morning style community library.
   Genre chips + search + card grid; tapping play queues the visible songs into
   the persistent mini player (MusicPlayerProvider in the root layout). The
   song modal shows the lyrics scrolling while the track plays. */
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Sidebar from '@/components/Sidebar';
import { api, API_URL } from '@/lib/api';
import { useMusicPlayer, PlayableSong } from '@/components/MusicPlayer';
import {
  Music, Search, Play, Heart, ArrowLeft, Upload, X, Clock, Pencil, Trash2, ListMusic,
} from 'lucide-react';

interface Song {
  id: number;
  title: string;
  artist: string;
  album: string | null;
  genre: string;
  lyrics: string | null;
  artwork_url: string | null;
  audio_url: string;
  duration_seconds: number | null;
  play_count: number;
  is_approved: boolean;
  uploader: string;
  is_mine: boolean;
  is_favorite: boolean;
  created_at: string | null;
}

const GENRES = ['Worship', 'Hymn', 'Psalm', 'Gospel', 'Prayer'];
const VIEWS = [
  { key: 'library', label: 'Library' },
  { key: 'favorites', label: 'Favorites' },
  { key: 'mine', label: 'My Uploads' },
] as const;
type ViewKey = (typeof VIEWS)[number]['key'];

const getToken = () => (typeof window !== 'undefined' ? localStorage.getItem('token') : null);

export default function MusicPage() {
  const player = useMusicPlayer();
  const [songs, setSongs] = useState<Song[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [view, setView] = useState<ViewKey>('library');
  const [genre, setGenre] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [isAuthed, setIsAuthed] = useState(false);

  // modal for the selected song (lyrics scroll)
  const [openSong, setOpenSong] = useState<Song | null>(null);

  // upload form
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [f, setF] = useState({ title: '', artist: '', album: '', genre: 'Worship', lyrics: '', artwork_url: '', audio_url: '' });
  const [audioPublicId, setAudioPublicId] = useState<string | null>(null);
  const [durationSeconds, setDurationSeconds] = useState<number | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [cloudReady, setCloudReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    setIsAuthed(!!getToken());
    fetch(`${API_URL}/api/media/status`)
      .then((r) => (r.ok ? r.json() : { configured: false }))
      .then((d: { configured: boolean }) => setCloudReady(d.configured))
      .catch(() => setCloudReady(false));
  }, []);

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  const fetchSongs = useCallback((p: number, append = false) => {
    if (view === 'mine' && !getToken()) {
      setSongs([]); setLoading(false); return;
    }
    setLoading(true);
    setFeedError('');
    let url: string;
    if (view === 'favorites') url = '/api/music/favorites';
    else if (view === 'mine') url = `/api/music/mine?page=${p}&page_size=24`;
    else {
      const params = new URLSearchParams({ page: String(p), page_size: '24' });
      if (genre) params.set('genre', genre);
      if (debouncedQuery) params.set('q', debouncedQuery);
      url = `/api/music?${params.toString()}`;
    }
    const req = view === 'library' || view === 'favorites' ? api.getPublic(url) : api.get(url);
    req
      .then((data: { items: Song[]; total?: number }) => {
        setSongs((prev) => (append ? [...prev, ...data.items] : data.items));
        setTotal(data.total ?? data.items.length);
        setPage(p);
      })
      .catch((e: Error) => setFeedError(e.message))
      .finally(() => setLoading(false));
  }, [view, genre, debouncedQuery]);

  useEffect(() => { fetchSongs(1); }, [fetchSongs]);

  const playable = (list: Song[]): PlayableSong[] =>
    list.filter((s) => s.audio_url).map((s) => ({
      id: s.id, title: s.title, artist: s.artist,
      audio_url: s.audio_url, artwork_url: s.artwork_url, duration_seconds: s.duration_seconds,
    }));

  const playFrom = (song: Song) => {
    const queue = playable(songs);
    const startIdx = queue.findIndex((q) => q.id === song.id);
    player.playQueue(queue, Math.max(0, startIdx));
    setOpenSong(song);
    setSongs((prev) => prev.map((s) => (s.id === song.id ? { ...s, play_count: s.play_count + 1 } : s)));
  };

  const toggleFavorite = async (song: Song) => {
    if (!isAuthed) { window.location.href = '/'; return; }
    try {
      const data = await api.post(`/api/music/${song.id}/favorite`, {});
      setSongs((prev) => prev.map((s) => (s.id === song.id ? { ...s, is_favorite: data.favorited } : s)));
      if (view === 'favorites' && !data.favorited) {
        setSongs((prev) => prev.filter((s) => s.id !== song.id));
      }
    } catch (e) {
      setFeedError(e instanceof Error ? e.message : 'Could not update favorite');
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setF({ title: '', artist: '', album: '', genre: 'Worship', lyrics: '', artwork_url: '', audio_url: '' });
    setAudioPublicId(null);
    setDurationSeconds(null);
    setUploadProgress(null);
    setFormError('');
  };

  const startEdit = (song: Song) => {
    setEditingId(song.id);
    setF({
      title: song.title, artist: song.artist, album: song.album || '',
      genre: song.genre, lyrics: song.lyrics || '', artwork_url: song.artwork_url || '',
      audio_url: song.audio_url,
    });
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAudioFile = async (file: File | null) => {
    if (!file) return;
    setUploadProgress(0);
    setFormError('');
    try {
      const res = await api.uploadWithProgress('/api/media/upload?kind=audio', file, (pct) => setUploadProgress(pct));
      setF((prev) => ({ ...prev, audio_url: res.secure_url }));
      setAudioPublicId(res.public_id);
      setDurationSeconds(typeof res.duration === 'number' ? Math.round(res.duration) : null);
      setUploadProgress(null);
    } catch (e) {
      setUploadProgress(null);
      setFormError(e instanceof Error ? e.message : 'Upload failed');
    }
  };

  const submitSong = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.title.trim() || !f.artist.trim() || !f.audio_url.trim()) {
      setFormError('Title, artist and an audio track are required.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    const payload = {
      title: f.title.trim(),
      artist: f.artist.trim(),
      album: f.album.trim() || null,
      genre: f.genre,
      lyrics: f.lyrics.trim() || null,
      artwork_url: f.artwork_url.trim() || null,
      audio_url: f.audio_url.trim(),
      audio_public_id: audioPublicId,
      duration_seconds: durationSeconds,
    };
    try {
      if (editingId) await api.patch(`/api/music/${editingId}`, payload);
      else await api.post('/api/music', payload);
      resetForm();
      setFormOpen(false);
      setView('mine');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the song.');
    } finally {
      setSubmitting(false);
    }
  };

  const removeSong = async (song: Song) => {
    if (!confirm(`Delete "${song.title}" from the library?`)) return;
    try {
      await api.del(`/api/music/${song.id}`);
      setSongs((prev) => prev.filter((s) => s.id !== song.id));
      setTotal((t) => Math.max(0, t - 1));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not delete.');
    }
  };

  const fmtDur = (s: Song) =>
    s.duration_seconds ? `${Math.floor(s.duration_seconds / 60)}:${String(s.duration_seconds % 60).padStart(2, '0')}` : '';

  return (
    <div className="flex min-h-screen bg-[#FBF7EE]">
      <Sidebar />
      {/* extra bottom padding so the fixed mini-player never covers the last row */}
      <div className={`flex-1 ml-0 md:ml-64 pt-20 md:pt-8 px-4 md:px-8 pb-8 ${player.isOpen ? 'pb-28' : ''} max-w-5xl mx-auto w-full`}>
        <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm text-[#23213A]/60 hover:text-[#23213A] mb-4">
          <ArrowLeft className="w-4 h-4" /> Back
        </Link>

        <header className="flex items-start justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#E3A857]/15 flex items-center justify-center">
              <Music className="w-5 h-5 text-[#E3A857]" />
            </div>
            <div>
              <h1 className="font-[family-name:var(--font-display)] text-xl md:text-2xl text-[#23213A]">Worship Music</h1>
              <p className="text-[#23213A]/50 text-sm mt-0.5">Songs to lift your heart — play, favorite, and sing along.</p>
            </div>
          </div>
          {isAuthed && (
            <button
              onClick={() => { setFormOpen((o) => !o); if (formOpen) resetForm(); }}
              className="px-4 py-2.5 rounded-xl bg-[#23213A] text-[#FBF7EE] text-sm font-medium hover:bg-[#171B33] transition whitespace-nowrap"
            >
              {formOpen ? 'Close' : 'Upload song'}
            </button>
          )}
        </header>

        {/* Upload / edit form */}
        {formOpen && (
          <form onSubmit={submitSong} className="bg-white p-4 md:p-6 rounded-2xl border border-[#23213A]/10 shadow-sm mb-8 space-y-4">
            <h2 className="font-[family-name:var(--font-display)] text-lg text-[#23213A]">
              {editingId ? 'Edit song' : 'Share a song'}
            </h2>
            {formError && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{formError}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Song title *"
                className="px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857]" maxLength={200} />
              <input value={f.artist} onChange={(e) => setF({ ...f, artist: e.target.value })} placeholder="Artist / ministry *"
                className="px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857]" maxLength={120} />
              <input value={f.album} onChange={(e) => setF({ ...f, album: e.target.value })} placeholder="Album (optional)"
                className="px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857]" />
              <input value={f.artwork_url} onChange={(e) => setF({ ...f, artwork_url: e.target.value })} placeholder="Artwork image URL (optional)"
                className="px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857]" type="url" />
            </div>
            <div className="flex flex-wrap gap-2">
              {GENRES.map((g) => (
                <button type="button" key={g} onClick={() => setF({ ...f, genre: g })}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${
                    f.genre === g ? 'bg-[#23213A] text-[#FBF7EE]' : 'bg-[#23213A]/5 text-[#23213A]/60 hover:bg-[#23213A]/10'
                  }`}>
                  {g}
                </button>
              ))}
            </div>

            {/* audio track */}
            <div className="border border-[#23213A]/10 rounded-xl p-4 space-y-3">
              <p className="text-sm font-medium text-[#23213A]/75">Audio track *</p>
              {uploadProgress !== null ? (
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-2 rounded-full bg-[#23213A]/10 overflow-hidden">
                    <div className="h-full bg-[#E3A857] transition-all" style={{ width: `${uploadProgress}%` }} />
                  </div>
                  <span className="text-xs text-[#23213A]/60 tabular-nums">{uploadProgress}%</span>
                </div>
              ) : cloudReady && !editingId ? (
                <label className="flex items-center gap-2 px-4 py-3 rounded-lg border border-dashed border-[#23213A]/25 text-sm text-[#23213A]/60 hover:border-[#E3A857] cursor-pointer transition">
                  <Upload className="w-4 h-4" />
                  {f.audio_url && audioPublicId ? 'Uploaded ✓ — choose another to replace' : 'Choose audio file (mp3, m4a, ogg…)'}
                  <input type="file" accept="audio/*" className="hidden" onChange={(e) => handleAudioFile(e.target.files?.[0] || null)} />
                </label>
              ) : null}
              <input value={f.audio_url} onChange={(e) => { setF({ ...f, audio_url: e.target.value }); setAudioPublicId(null); }}
                placeholder={cloudReady ? '…or paste an audio URL' : 'Paste the audio file URL *'}
                className="w-full px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857]" type="url" />
            </div>

            <textarea value={f.lyrics} onChange={(e) => setF({ ...f, lyrics: e.target.value })}
              placeholder="Lyrics (optional) — members can read along while the song plays"
              rows={6} className="w-full px-4 py-3 rounded-lg border border-[#23213A]/15 text-sm focus:outline-none focus:border-[#E3A857] resize-y font-mono" />

            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-[#23213A]/45">Songs are reviewed by a moderator before appearing in the Library.</p>
              <button type="submit" disabled={submitting || uploadProgress !== null}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#23213A] text-[#FBF7EE] text-sm font-medium hover:bg-[#171B33] transition disabled:opacity-50">
                <Music className="w-4 h-4" /> {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Upload song'}
              </button>
            </div>
          </form>
        )}

        {/* Controls: views, genres, search */}
        <div className="flex flex-col sm:flex-row gap-3 mb-5">
          <div className="flex gap-1.5 bg-white border border-[#23213A]/10 rounded-xl p-1.5 w-fit">
            {VIEWS.map((v) => (
              <button key={v.key} onClick={() => setView(v.key)}
                className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition ${
                  view === v.key ? 'bg-[#23213A] text-[#FBF7EE]' : 'text-[#23213A]/60 hover:bg-[#23213A]/5'
                }`}>
                {v.label}
              </button>
            ))}
          </div>
          {view === 'library' && (
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#23213A]/40" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by title or artist…"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#23213A]/15 bg-white text-sm focus:outline-none focus:border-[#E3A857]"
              />
            </div>
          )}
        </div>

        {view === 'library' && (
          <div className="flex flex-wrap gap-2 mb-6">
            <button onClick={() => setGenre(null)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${
                !genre ? 'bg-[#E3A857] text-[#171B33]' : 'bg-white text-[#23213A]/55 border border-[#23213A]/10 hover:border-[#E3A857]/50'
              }`}>
              All genres
            </button>
            {GENRES.map((g) => (
              <button key={g} onClick={() => setGenre(genre === g ? null : g)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${
                  genre === g ? 'bg-[#E3A857] text-[#171B33]' : 'bg-white text-[#23213A]/55 border border-[#23213A]/10 hover:border-[#E3A857]/50'
                }`}>
                {g}
              </button>
            ))}
          </div>
        )}

        {/* Grid */}
        {view !== 'library' && !isAuthed ? (
          <div className="bg-white p-8 rounded-2xl border border-[#23213A]/10 text-center">
            <p className="text-[#23213A]/60 mb-4">Sign in to see your favorites and uploads.</p>
            <button onClick={() => (window.location.href = '/')} className="px-6 py-2.5 rounded-lg bg-[#23213A] text-[#FBF7EE] text-sm font-medium">Log In</button>
          </div>
        ) : feedError ? (
          <div className="bg-white p-6 rounded-2xl border border-[#23213A]/10 text-center">
            <p className="text-[#23213A]/60 text-sm mb-3">{feedError}</p>
            <button onClick={() => fetchSongs(1)} className="px-4 py-2 rounded-lg bg-[#23213A] text-[#FBF7EE] text-sm">Retry</button>
          </div>
        ) : loading && songs.length === 0 ? (
          <div className="flex items-center justify-center h-48">
            <div className="w-8 h-8 border-2 border-[#23213A]/20 border-t-[#23213A] rounded-full animate-spin" />
          </div>
        ) : songs.length === 0 ? (
          <div className="bg-white p-8 md:p-12 rounded-2xl border border-[#23213A]/10 text-center">
            <ListMusic className="w-12 h-12 text-[#23213A]/20 mx-auto mb-4" strokeWidth={1.5} />
            <p className="text-[#23213A]/50">
              {view === 'favorites' ? 'No favorites yet — tap the heart on any song.'
                : view === 'mine' ? "You haven't uploaded any songs yet."
                : 'No songs match — try another genre or search.'}
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {songs.map((s) => {
                const isCurrent = player.current?.id === s.id;
                return (
                  <div key={s.id} className="bg-white rounded-2xl border border-[#23213A]/10 shadow-sm overflow-hidden group">
                    <button onClick={() => setOpenSong(s)} className="block w-full text-left">
                      <div className="aspect-square bg-gradient-to-br from-[#23213A] to-[#171B33] relative">
                        {s.artwork_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={s.artwork_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Music className="w-10 h-10 text-[#E3A857]/50" strokeWidth={1.25} />
                          </div>
                        )}
                        {!s.is_approved && (
                          <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/60 text-white text-[10px] font-medium">
                            <Clock className="w-3 h-3" /> Pending review
                          </span>
                        )}
                        <span
                          onClick={(e) => { e.stopPropagation(); playFrom(s); }}
                          className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#E3A857] flex items-center justify-center shadow-lg translate-y-1 opacity-90 group-hover:opacity-100 group-hover:translate-y-0 transition"
                          role="button"
                          aria-label={`Play ${s.title}`}
                        >
                          {isCurrent && player.isPlaying ? (
                            <span className="flex items-end gap-0.5 h-4">
                              <span className="w-1 h-3 bg-[#171B33] rounded-full animate-pulse" />
                              <span className="w-1 h-4 bg-[#171B33] rounded-full animate-pulse [animation-delay:150ms]" />
                              <span className="w-1 h-2 bg-[#171B33] rounded-full animate-pulse [animation-delay:300ms]" />
                            </span>
                          ) : (
                            <Play className="w-4 h-4 text-[#171B33] ml-0.5" fill="currentColor" />
                          )}
                        </span>
                      </div>
                    </button>
                    <div className="p-3">
                      <p className="text-sm font-medium text-[#23213A] truncate">{s.title}</p>
                      <p className="text-xs text-[#23213A]/50 truncate">{s.artist}</p>
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-[10px] uppercase tracking-wide text-[#E3A857] font-semibold">{s.genre}{fmtDur(s) ? ` • ${fmtDur(s)}` : ''}</span>
                        <button onClick={() => toggleFavorite(s)} aria-label="Favorite"
                          className={`p-1.5 rounded-full transition ${s.is_favorite ? 'text-red-500' : 'text-[#23213A]/25 hover:text-red-400'}`}>
                          <Heart className="w-4 h-4" fill={s.is_favorite ? 'currentColor' : 'none'} />
                        </button>
                      </div>
                      {s.is_mine && (
                        <div className="flex items-center justify-between mt-1 pt-2 border-t border-[#23213A]/5">
                          <span className="text-[10px] text-[#23213A]/40">your upload • {s.play_count} plays</span>
                          <div className="flex gap-0.5">
                            <button onClick={() => startEdit(s)} className="p-1.5 rounded text-[#23213A]/40 hover:text-[#23213A]" aria-label="Edit song">
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => removeSong(s)} className="p-1.5 rounded text-[#23213A]/40 hover:text-red-600" aria-label="Delete song">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {view === 'library' && songs.length < total && (
              <div className="text-center pt-6">
                <button onClick={() => fetchSongs(page + 1, true)} disabled={loading}
                  className="px-5 py-2.5 rounded-xl border border-[#23213A]/20 text-sm font-medium text-[#23213A] hover:bg-[#23213A]/5 transition disabled:opacity-50">
                  {loading ? 'Loading…' : `Load more (${total - songs.length} remaining)`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Song modal: lyrics scroll while the persistent player keeps playing */}
      {openSong && (
        <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4" onClick={() => setOpenSong(null)}>
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[80vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3 p-4 md:p-5 border-b border-[#23213A]/10">
              <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-[#23213A] to-[#171B33] flex items-center justify-center flex-shrink-0 overflow-hidden">
                {openSong.artwork_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={openSong.artwork_url} alt="" className="w-full h-full object-cover" />
                ) : (
                  <Music className="w-6 h-6 text-[#E3A857]/60" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-[family-name:var(--font-display)] text-lg text-[#23213A] truncate">{openSong.title}</h3>
                <p className="text-sm text-[#23213A]/55 truncate">{openSong.artist}{openSong.album ? ` — ${openSong.album}` : ''}</p>
                <p className="text-xs text-[#23213A]/40 mt-0.5">{openSong.genre} • {openSong.play_count} plays • shared by {openSong.uploader}</p>
              </div>
              <button onClick={() => setOpenSong(null)} className="p-1.5 rounded-lg text-[#23213A]/40 hover:bg-[#23213A]/5" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex items-center gap-3 px-4 md:px-5 py-3 border-b border-[#23213A]/10">
              <button onClick={() => playFrom(openSong)}
                className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#E3A857] text-[#171B33] text-sm font-semibold hover:bg-[#E3A857]/85 transition">
                <Play className="w-4 h-4" fill="currentColor" />
                {player.current?.id === openSong.id && player.isPlaying ? 'Playing' : 'Play'}
              </button>
              <button onClick={() => toggleFavorite(openSong)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-sm font-medium transition ${
                  openSong.is_favorite ? 'border-red-200 text-red-500 bg-red-50' : 'border-[#23213A]/15 text-[#23213A]/60 hover:border-red-200'
                }`}>
                <Heart className="w-4 h-4" fill={openSong.is_favorite ? 'currentColor' : 'none'} />
                {openSong.is_favorite ? 'Favorited' : 'Favorite'}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 md:p-5">
              {openSong.lyrics ? (
                <pre className="font-[family-name:var(--font-body)] whitespace-pre-wrap text-[#23213A]/80 leading-relaxed text-sm md:text-base">
                  {openSong.lyrics}
                </pre>
              ) : (
                <p className="text-sm text-[#23213A]/45 text-center py-8">No lyrics shared for this song yet.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
