'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { API_URL } from '@/lib/api';
import { PageShell, PageHeader, Card, Field, inputCls, textareaCls, btn, Badge, Alert, StatTile, Modal } from '@/components/ui';
import {
  Sunrise, Mic, Video, Lightbulb, Heart, Users, Sparkles, Music as MusicIcon,
  Upload, Link2, Clock, Trash2, Eye, UserCog, LayoutDashboard, MessagesSquare, Pencil, Search,
  Activity, Database, Wifi, ShieldCheck, ShieldOff,
} from 'lucide-react';

type TabKey = 'overview' | 'chat' | 'devotions' | 'series' | 'sermons' | 'facts' | 'prayers' | 'testimonies' | 'music' | 'users';

const TABS: { key: TabKey; label: string; icon: React.ElementType }[] = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'devotions', label: 'Devotions', icon: Sunrise },
  { key: 'series', label: 'Series', icon: Mic },
  { key: 'sermons', label: 'Sermons', icon: Video },
  { key: 'facts', label: 'Facts', icon: Lightbulb },
  { key: 'prayers', label: 'Prayers', icon: Heart },
  { key: 'chat', label: 'Chat', icon: MessagesSquare },
  { key: 'testimonies', label: 'Testimonies', icon: Sparkles },
  { key: 'music', label: 'Music', icon: MusicIcon },
  { key: 'users', label: 'Users', icon: Users },
];

export default function AdminDashboard() {
  const [checking, setChecking] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [tab, setTab] = useState<TabKey>('overview');
  const router = useRouter();

  const [devotions, setDevotions] = useState<any[]>([]);
  const [series, setSeries] = useState<any[]>([]);
  const [facts, setFacts] = useState<any[]>([]);
  const [prayers, setPrayers] = useState<any[]>([]);
  const [testimonies, setTestimonies] = useState<any[]>([]);
  const [songs, setSongs] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [userCount, setUserCount] = useState(0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [overview, setOverview] = useState<any>(null);
  const [chat, setChat] = useState<{ id: string; sender_name: string | null; content: string | null; file_name: string | null; timestamp: string | null }[]>([]);
  const [chatQuery, setChatQuery] = useState('');
  const [userQuery, setUserQuery] = useState('');
  const [seriesSermons, setSeriesSermons] = useState<{ id: number; title: string; speaker_name: string; bible_passage: string }[]>([]);
  // edit dialog shared by devotions / facts / series
  const [editing, setEditing] = useState<{ kind: 'devotions' | 'facts' | 'sermon-series'; id: number; values: Record<string, string> } | null>(null);
  const [meId, setMeId] = useState<number | null>(null);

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

  useEffect(() => {
    const check = async () => {
      try {
        const user = await api.get('/users/me');
        if (!user.is_admin) { router.replace('/dashboard'); return; }
        setAllowed(true);
        setMeId(user.id);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const loadData = async () => {
    try {
      const [devs, ser, factsData, prayersData, testimoniesData, songsData, usersData] = await Promise.all([
        api.get('/api/admin/devotions').catch(() => ({ items: [] })),
        api.get('/api/admin/sermon-series').catch(() => ({ items: [] })),
        api.get('/api/facts').catch(() => ({ items: [] })),
        api.get('/api/admin/prayer-requests').catch(() => ({ items: [] })),
        api.get('/api/admin/testimonies?page_size=100').catch(() => ({ items: [] })),
        api.get('/api/admin/songs?page_size=100').catch(() => ({ items: [] })),
        api.get('/api/admin/users').catch(() => ({ users: [], total_count: 0 })),
      ]);
      api.get('/api/admin/overview').then(setOverview).catch(() => {});
      setDevotions(devs?.items || []);
      setSeries(ser?.items || []);
      setFacts(factsData?.items || []);
      setPrayers(prayersData?.items || []);
      setTestimonies(testimoniesData?.items || []);
      setSongs(songsData?.items || []);
      setUsers(usersData?.users || []);
      setUserCount(usersData?.total_count || 0);
    } catch (err) {
      console.error('Failed to load admin data', err);
    }
  };

  const submitDevotion = async (e: React.FormEvent) => {
    e.preventDefault(); setSubmitting(true); setMessage('');
    try {
      await api.post('/api/admin/devotions', devForm);
      setMessage('Devotion created successfully.');
      setDevForm({ title: '', date: '', bible_reference: '', content: '', author: '', is_published: true });
      loadData();
    } catch { setMessage('Failed to create devotion.'); }
    finally { setSubmitting(false); }
  };

  const submitSeries = async (e: React.FormEvent) => {
    e.preventDefault(); setSubmitting(true); setMessage('');
    try {
      await api.post('/api/admin/sermon-series', seriesForm);
      setMessage('Series created successfully.');
      setSeriesForm({ title: '', description: '', speaker_name: '', thumbnail_url: '' });
      loadData();
    } catch { setMessage('Failed to create series.'); }
    finally { setSubmitting(false); }
  };

  const submitSermon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sermonMediaMode === 'link' && !sermonForm.video_url.trim()) { setMessage('Paste a video URL or switch to “Upload file”.'); return; }
    setSubmitting(true); setMessage('');
    if (!selectedSeriesId) { setMessage('Choose a series first.'); return; }
    const targetSeriesId = selectedSeriesId;
    try {
      await api.post(`/api/admin/sermon-series/${targetSeriesId}/sermons`, {
        ...sermonForm,
        video_source: sermonMediaMode === 'upload' ? 'cloudinary' : 'url',
      });
      setMessage('Sermon created successfully.');
      setSermonForm({ title: '', description: '', speaker_name: '', video_url: '', bible_passage: '', video_source: 'url', video_public_id: null, duration_seconds: null });
      setSermonMediaMode('link');
      loadSeriesSermons(targetSeriesId);
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Failed to create sermon.'); }
    finally { setSubmitting(false); }
  };

  const handleSermonFile = async (file: File | null) => {
    if (!file) return;
    setSermonUploadProgress(0); setMessage('');
    try {
      const res = await api.uploadWithProgress('/api/media/upload?kind=video', file, (pct) => setSermonUploadProgress(pct));
      setSermonForm((prev) => ({
        ...prev, video_url: res.secure_url, video_public_id: res.public_id,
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
    try { await api.del(`/api/testimonies/${id}`); setTestimonies((prev) => prev.filter((t) => t.id !== id)); }
    catch { setMessage('Delete failed.'); }
  };

  const adminDeleteSong = async (id: number) => {
    if (!confirm('Delete this song permanently?')) return;
    try { await api.del(`/api/music/${id}`); setSongs((prev) => prev.filter((s) => s.id !== id)); }
    catch { setMessage('Delete failed.'); }
  };

  const submitFact = async (e: React.FormEvent) => {
    e.preventDefault(); setSubmitting(true); setMessage('');
    try {
      await api.post('/api/admin/facts', factForm);
      setMessage('Fact created successfully.');
      setFactForm({ title: '', category: '', content: '', bible_reference: '', difficulty_level: 'Beginner' });
      loadData();
    } catch { setMessage('Failed to create fact.'); }
    finally { setSubmitting(false); }
  };

  const loadChat = async (q = chatQuery) => {
    try { setChat((await api.get(`/api/admin/chat/messages?limit=150&q=${encodeURIComponent(q)}`)).items); }
    catch { setMessage('Could not load chat messages.'); }
  };
  const deleteChat = async (id: string) => {
    if (!confirm('Delete this chat message for everyone?')) return;
    try { await api.del(`/api/chat/messages/${id}`); setChat((prev) => prev.filter((m) => m.id !== id)); }
    catch { setMessage('Delete failed.'); }
  };
  const searchUsers = async (q: string) => {
    try {
      const d = await api.get(`/api/admin/users/search?q=${encodeURIComponent(q)}&page_size=50`);
      setUsers(d.items);
    } catch { setMessage('User search failed.'); }
  };
  const toggleAdmin = async (u: { id: number; username: string; is_admin: boolean }) => {
    if (!confirm(u.is_admin ? `Remove admin rights from ${u.username}?` : `Make ${u.username} an admin? They will be able to publish, delete and moderate everything.`)) return;
    try {
      await api.patch(`/api/admin/users/${u.id}/role`, { is_admin: !u.is_admin });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, is_admin: !u.is_admin } : x)));
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Role change failed.'); }
  };
  const loadSeriesSermons = async (id: number | null) => {
    setSelectedSeriesId(id);
    if (!id) { setSeriesSermons([]); return; }
    try { setSeriesSermons(await api.get(`/api/admin/sermon-series/${id}/sermons`)); } catch { setSeriesSermons([]); }
  };
  const deleteSermon = async (id: number) => {
    if (!confirm('Delete this sermon?')) return;
    try { await api.del(`/api/admin/sermons/${id}`); setSeriesSermons((prev) => prev.filter((x) => x.id !== id)); }
    catch { setMessage('Delete failed.'); }
  };
  const removeItem = async (kind: 'devotions' | 'facts' | 'sermon-series', id: number, label: string) => {
    if (!confirm(`Delete “${label}”?${kind === 'sermon-series' ? ' All sermons in it will be deleted too.' : ''}`)) return;
    try { await api.del(`/api/admin/${kind}/${id}`); setMessage('Deleted.'); loadData(); }
    catch (err) { setMessage(err instanceof Error ? err.message : 'Delete failed.'); }
  };
  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSubmitting(true);
    try {
      await api.patch(`/api/admin/${editing.kind}/${editing.id}`, editing.values);
      setEditing(null); setMessage('Saved.'); loadData();
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Save failed.'); }
    finally { setSubmitting(false); }
  };
  const EDIT_FIELDS: Record<string, { key: string; label: string; long?: boolean; type?: string }[]> = {
    devotions: [{ key: 'title', label: 'Title' }, { key: 'date', label: 'Date', type: 'date' }, { key: 'bible_reference', label: 'Bible reference' }, { key: 'author', label: 'Author' }, { key: 'content', label: 'Content', long: true }],
    facts: [{ key: 'title', label: 'Title' }, { key: 'category', label: 'Category' }, { key: 'bible_reference', label: 'Bible reference' }, { key: 'content', label: 'Content', long: true }],
    'sermon-series': [{ key: 'title', label: 'Title' }, { key: 'speaker_name', label: 'Speaker' }, { key: 'thumbnail_url', label: 'Thumbnail URL' }, { key: 'description', label: 'Description', long: true }],
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const startEdit = (kind: 'devotions' | 'facts' | 'sermon-series', item: any) => {
    const values: Record<string, string> = {};
    for (const f of EDIT_FIELDS[kind]) values[f.key] = f.key === 'date' ? String(item.date || '').slice(0, 10) : (item[f.key] ?? '');
    setEditing({ kind, id: item.id, values });
  };
  const RowActions = ({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) => (
    <div className="flex items-center gap-1 flex-shrink-0">
      <button onClick={onEdit} className="p-2 rounded-lg text-ink/45 hover:text-ink hover:bg-ink/5 transition" aria-label="Edit"><Pencil className="w-4 h-4" /></button>
      <button onClick={onDelete} className="p-2 rounded-lg text-ink/40 hover:text-red-600 hover:bg-red-50 transition" aria-label="Delete"><Trash2 className="w-4 h-4" /></button>
    </div>
  );

  const handleImpersonate = async (userId: number) => {
    if (!confirm('View the app as this user? You can return to your admin account from the banner at the top.')) return;
    try {
      const res = await api.post(`/api/admin/impersonate/${userId}`, {});
      const own = localStorage.getItem('token');
      if (own && !localStorage.getItem('adminToken')) localStorage.setItem('adminToken', own);
      localStorage.setItem('token', res.access_token);
      router.push('/dashboard');
    } catch { setMessage('Failed to impersonate user.'); }
  };

  if (checking) return (
    <div className="flex items-center justify-center min-h-screen bg-parchment">
      <div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
    </div>
  );
  if (!allowed) return null;

  const pendingTestimonies = testimonies.filter((x) => !x.is_approved).length;
  const pendingSongs = songs.filter((x) => !x.is_approved).length;
  const tabCount = (k: TabKey) =>
    k === 'users' ? userCount
    : k === 'testimonies' ? pendingTestimonies
    : k === 'music' ? pendingSongs
    : undefined;

  return (
    <PageShell width="xl">
      <PageHeader eyebrow="Administration" title="Content & Community" subtitle="Publish content, moderate the community, and manage accounts." />

      {/* Tab bar */}
      <div className="flex gap-1.5 mb-8 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1">
        {TABS.map(({ key, label, icon: Icon }) => {
          const count = tabCount(key);
          const active = tab === key;
          return (
            <button
              key={key}
              onClick={() => {
                setTab(key); setMessage('');
                if (key === 'chat' && chat.length === 0) loadChat('');
                if (key === 'overview') api.get('/api/admin/overview').then(setOverview).catch(() => {});
              }}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition ${
                active ? 'bg-ink text-cream' : 'bg-white border border-ink/10 text-ink/60 hover:bg-ink/5'
              }`}
            >
              <Icon className="w-4 h-4" /> {label}
              {count !== undefined && count > 0 && (
                <span className={`text-xs px-1.5 py-0.5 rounded-full ${active ? 'bg-cream/20' : 'bg-ink/8'}`}>{count}</span>
              )}
            </button>
          );
        })}
      </div>

      {message && <div className="mb-6"><Alert>{message}</Alert></div>}

      {/* OVERVIEW */}
      {tab === 'overview' && (
        !overview ? <p className="text-sm text-ink/50">Loading overview…</p> : (() => {
          const o = overview;
          const max = Math.max(1, ...o.activity_14d.map((a: { active_users: number }) => a.active_users));
          const dbOk = ['ok', 'up to date', 'adopted', 'upgraded'].some((w) => String(o.health.database.state).includes(w));
          return (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatTile icon={Users} label="Members" value={o.users.total} caption={`+${o.users.new_7d} this week`} />
                <StatTile icon={Activity} label="Active today" value={o.users.active_today} caption={`${o.health.online_now} in chat now`} />
                <StatTile icon={Sparkles} label="Testimonies" value={o.pending.testimonies} caption="Awaiting review" iconTone={o.pending.testimonies ? 'bg-gold/15 text-gold-deep' : undefined} />
                <StatTile icon={MusicIcon} label="Songs" value={o.pending.songs} caption="Awaiting review" iconTone={o.pending.songs ? 'bg-gold/15 text-gold-deep' : undefined} />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card className="p-6 lg:col-span-2">
                  <h2 className="font-display text-lg text-ink">Daily active members</h2>
                  <p className="text-xs text-ink/45 mb-5">Last 14 days: anyone who read, prayed, finished a devotion or a plan day</p>
                  <div className="flex items-end gap-1.5 h-40">
                    {o.activity_14d.map((a: { date: string; active_users: number }) => (
                      <div key={a.date} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group" title={`${a.date}: ${a.active_users}`}>
                        <span className="text-[10px] text-ink/50 tabular-nums opacity-0 group-hover:opacity-100">{a.active_users}</span>
                        <div className="w-full rounded-t-md bg-gold/70 group-hover:bg-gold-deep transition" style={{ height: `${Math.max(3, (a.active_users / max) * 100)}%` }} />
                        <span className="text-[10px] text-ink/40">{new Date(`${a.date}T00:00:00`).getDate()}</span>
                      </div>
                    ))}
                  </div>
                </Card>
                <Card className="p-6">
                  <h2 className="font-display text-lg text-ink mb-4">System health</h2>
                  <ul className="space-y-3 text-sm">
                    <li className="flex items-start gap-2.5"><Database className={`w-4 h-4 mt-0.5 ${dbOk ? 'text-emerald-600' : 'text-amber-600'}`} />
                      <span><span className="font-medium text-ink">Database</span><span className="block text-xs text-ink/55">{o.health.database.state}{o.health.database.revision ? ` · ${o.health.database.revision}` : ''}</span></span></li>
                    <li className="flex items-start gap-2.5"><Wifi className="w-4 h-4 mt-0.5 text-emerald-600" />
                      <span><span className="font-medium text-ink">Chat</span><span className="block text-xs text-ink/55">{o.health.online_now} connected · {o.engagement.chat_messages_7d} messages this week</span></span></li>
                    <li className="flex items-start gap-2.5"><ShieldCheck className="w-4 h-4 mt-0.5 text-ink/50" />
                      <span><span className="font-medium text-ink">Admins</span><span className="block text-xs text-ink/55">{o.users.admins} · {o.users.with_push} members with push · {o.users.with_voice} voice clones</span></span></li>
                  </ul>
                </Card>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  ['Open prayers', o.engagement.prayers_open], ['Answered prayers', o.engagement.prayers_answered],
                  ['New prayers (24h)', o.engagement.prayers_24h], ['Following a plan', o.engagement.plan_followers],
                  ['Devotions read (7d)', o.engagement.devotions_read_7d], ['Lessons kept', o.engagement.lessons_kept],
                  ['Devotions', o.content.devotions], ['Sermons', `${o.content.sermons} in ${o.content.sermon_series} series`],
                ].map(([label, value]) => (
                  <Card key={label as string} className="p-4"><p className="text-xs text-ink/50">{label}</p><p className="font-display text-xl text-ink mt-1 tabular-nums">{value}</p></Card>
                ))}
              </div>

              <Card className="overflow-hidden">
                <h2 className="font-display text-lg text-ink px-6 pt-5 pb-3">Newest members</h2>
                <div className="divide-y divide-ink/5">
                  {o.recent_users.map((u: { id: number; username: string; email: string; created_at: string | null }) => (
                    <div key={u.id} className="px-6 py-3 flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0"><span className="font-medium text-ink">{u.username}</span> <span className="text-ink/45 truncate">{u.email}</span></span>
                      <span className="text-xs text-ink/40 flex-shrink-0">{u.created_at ? new Date(u.created_at).toLocaleDateString() : ''}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          );
        })()
      )}

      {/* CHAT MODERATION */}
      {tab === 'chat' && (
        <>
          <form onSubmit={(e) => { e.preventDefault(); loadChat(); }} className="flex gap-2 mb-4">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-ink/35 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input value={chatQuery} onChange={(e) => setChatQuery(e.target.value)} placeholder="Search messages or file names…" className={`${inputCls} pl-10`} />
            </div>
            <button className={btn('primary', 'px-5')}>Search</button>
          </form>
          <Card className="divide-y divide-ink/5 overflow-hidden">
            {chat.length === 0 ? <p className="p-8 text-center text-ink/50 text-sm">No messages.</p> : chat.map((m) => (
              <div key={m.id} className="p-4 md:px-5 flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-ink/45"><span className="font-medium text-ink/70">{m.sender_name || 'Deleted user'}</span> · {m.timestamp ? new Date(m.timestamp).toLocaleString() : ''}</p>
                  <p className="text-sm text-ink/85 mt-1 break-words whitespace-pre-line">{m.content || (m.file_name ? `📎 ${m.file_name}` : '')}</p>
                </div>
                <button onClick={() => deleteChat(m.id)} className="p-2 rounded-lg text-ink/40 hover:text-red-600 hover:bg-red-50 transition flex-shrink-0" aria-label="Delete message"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </Card>
        </>
      )}

      {/* DEVOTIONS */}
      {tab === 'devotions' && (
        <>
          <Card className="p-6 mb-8">
            <h2 className="font-display text-xl text-ink mb-5">New Devotion</h2>
            <form onSubmit={submitDevotion} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Title" required><input required value={devForm.title} onChange={(e) => setDevForm({ ...devForm, title: e.target.value })} className={inputCls} /></Field>
                <Field label="Date" required><input required type="date" value={devForm.date} onChange={(e) => setDevForm({ ...devForm, date: e.target.value })} className={inputCls} /></Field>
                <Field label="Bible reference" required><input required value={devForm.bible_reference} onChange={(e) => setDevForm({ ...devForm, bible_reference: e.target.value })} className={inputCls} /></Field>
                <Field label="Author" required><input required value={devForm.author} onChange={(e) => setDevForm({ ...devForm, author: e.target.value })} className={inputCls} /></Field>
              </div>
              <Field label="Content" required><textarea required value={devForm.content} onChange={(e) => setDevForm({ ...devForm, content: e.target.value })} rows={6} className={textareaCls} /></Field>
              <button type="submit" disabled={submitting} className={btn('primary', 'px-8 py-3')}>{submitting ? 'Publishing…' : 'Create Devotion'}</button>
            </form>
          </Card>
          <Card className="divide-y divide-ink/5 overflow-hidden">
            {devotions.length === 0 ? (
              <p className="p-8 text-center text-ink/50 text-sm">No devotions yet.</p>
            ) : devotions.map((d) => (
              <div key={d.id} className="p-4 md:p-5 flex items-center justify-between gap-3">
                <div className="min-w-0"><p className="font-medium text-ink truncate">{d.title}</p><p className="text-sm text-ink/50">{d.bible_reference}</p></div>
                <span className="text-xs text-ink/40 flex-shrink-0 ml-auto">{String(d.date).slice(0, 10)}{String(d.date).slice(0, 10) > new Date().toISOString().slice(0, 10) && ' · scheduled'}</span>
                <RowActions onEdit={() => startEdit('devotions', d)} onDelete={() => removeItem('devotions', d.id, d.title)} />
              </div>
            ))}
          </Card>
        </>
      )}

      {/* SERIES */}
      {tab === 'series' && (
        <>
          <Card className="p-6 mb-8">
            <h2 className="font-display text-xl text-ink mb-5">New Series</h2>
            <form onSubmit={submitSeries} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Title" required><input required value={seriesForm.title} onChange={(e) => setSeriesForm({ ...seriesForm, title: e.target.value })} className={inputCls} /></Field>
                <Field label="Speaker name" required><input required value={seriesForm.speaker_name} onChange={(e) => setSeriesForm({ ...seriesForm, speaker_name: e.target.value })} className={inputCls} /></Field>
                <Field label="Thumbnail URL" required><input required value={seriesForm.thumbnail_url} onChange={(e) => setSeriesForm({ ...seriesForm, thumbnail_url: e.target.value })} className={inputCls} /></Field>
              </div>
              <Field label="Description" required><textarea required value={seriesForm.description} onChange={(e) => setSeriesForm({ ...seriesForm, description: e.target.value })} rows={4} className={textareaCls} /></Field>
              <button type="submit" disabled={submitting} className={btn('primary', 'px-8 py-3')}>{submitting ? 'Publishing…' : 'Create Series'}</button>
            </form>
          </Card>
          <Card className="divide-y divide-ink/5 overflow-hidden">
            {series.length === 0 ? <p className="p-8 text-center text-ink/50 text-sm">No series yet.</p> : series.map((s) => (
              <div key={s.id} className="p-4 md:p-5 flex items-center gap-3">
                <div className="flex-1 min-w-0"><p className="font-medium text-ink">{s.title}</p><p className="text-sm text-ink/50">{s.speaker_name}</p></div>
                <button onClick={() => { setTab('sermons'); loadSeriesSermons(s.id); }} className={btn('ghost', 'px-3 py-1.5 text-xs')}>Sermons</button>
                <RowActions onEdit={() => startEdit('sermon-series', s)} onDelete={() => removeItem('sermon-series', s.id, s.title)} />
              </div>
            ))}
          </Card>
        </>
      )}

      {/* SERMONS */}
      {tab === 'sermons' && (
        <Card className="p-6">
          <h2 className="font-display text-xl text-ink mb-5">New Sermon</h2>
          <form onSubmit={submitSermon} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field label="Series" required hint="The series this sermon belongs to.">
                <select required value={selectedSeriesId ?? ''} onChange={(e) => loadSeriesSermons(e.target.value ? Number(e.target.value) : null)} className={inputCls}>
                  <option value="">Choose a series…</option>
                  {series.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                </select>
              </Field>
              <Field label="Title" required><input required value={sermonForm.title} onChange={(e) => setSermonForm({ ...sermonForm, title: e.target.value })} className={inputCls} /></Field>
              <Field label="Speaker name" required><input required value={sermonForm.speaker_name} onChange={(e) => setSermonForm({ ...sermonForm, speaker_name: e.target.value })} className={inputCls} /></Field>
              <Field label="Bible passage" required><input required value={sermonForm.bible_passage} onChange={(e) => setSermonForm({ ...sermonForm, bible_passage: e.target.value })} className={inputCls} /></Field>
            </div>

            <div className="border border-ink/10 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium text-ink/75">Sermon video *</span>
                <button type="button" onClick={() => setSermonMediaMode('link')} className={sermonMediaMode === 'link' ? btn('primary', 'px-3 py-1.5 text-xs') : btn('ghost', 'px-3 py-1.5 text-xs')}>
                  <Link2 className="w-3.5 h-3.5" /> Paste link
                </button>
                {cloudReady ? (
                  <button type="button" onClick={() => setSermonMediaMode('upload')} className={sermonMediaMode === 'upload' ? btn('primary', 'px-3 py-1.5 text-xs') : btn('ghost', 'px-3 py-1.5 text-xs')}>
                    <Upload className="w-3.5 h-3.5" /> Upload file
                  </button>
                ) : (
                  <span className="text-xs text-ink/40 italic">Cloudinary not configured — link only</span>
                )}
              </div>
              {sermonMediaMode === 'upload' && (
                sermonUploadProgress !== null ? (
                  <div className="flex items-center gap-3">
                    <div className="flex-1 h-2 rounded-full bg-ink/10 overflow-hidden"><div className="h-full bg-gold transition-all" style={{ width: `${sermonUploadProgress}%` }} /></div>
                    <span className="text-xs text-ink/60 tabular-nums">{sermonUploadProgress}%</span>
                  </div>
                ) : (
                  <label className="flex items-center gap-2 px-4 py-3 rounded-lg border border-dashed border-ink/25 text-sm text-ink/60 hover:border-gold cursor-pointer transition">
                    <Upload className="w-4 h-4" />
                    {sermonForm.video_public_id ? 'Uploaded ✓ — choose another to replace' : 'Choose sermon video (mp4, mov… up to 100 MB)'}
                    <input type="file" accept="video/*" className="hidden" onChange={(e) => handleSermonFile(e.target.files?.[0] || null)} />
                  </label>
                )
              )}
              <input required={sermonMediaMode === 'link'} placeholder={sermonMediaMode === 'upload' ? 'Cloudinary URL (filled automatically)' : 'YouTube / Vimeo / direct video URL *'} value={sermonForm.video_url} onChange={(e) => setSermonForm((prev) => ({ ...prev, video_url: e.target.value, video_public_id: null }))} type="url" className={inputCls} />
            </div>

            <Field label="Description" required><textarea required value={sermonForm.description} onChange={(e) => setSermonForm({ ...sermonForm, description: e.target.value })} rows={4} className={textareaCls} /></Field>
            <button type="submit" disabled={submitting} className={btn('primary', 'px-8 py-3')}>{submitting ? 'Publishing…' : 'Create Sermon'}</button>
          </form>
        </Card>
      )}
      {tab === 'sermons' && selectedSeriesId && (
        <Card className="divide-y divide-ink/5 overflow-hidden mt-6">
          <p className="px-5 py-3 text-sm font-medium text-ink/70">In this series ({seriesSermons.length})</p>
          {seriesSermons.map((x) => (
            <div key={x.id} className="p-4 md:px-5 flex items-center gap-3">
              <div className="flex-1 min-w-0"><p className="font-medium text-ink truncate">{x.title}</p><p className="text-sm text-ink/50">{x.speaker_name} · {x.bible_passage}</p></div>
              <button onClick={() => deleteSermon(x.id)} className="p-2 rounded-lg text-ink/40 hover:text-red-600 hover:bg-red-50 transition" aria-label="Delete sermon"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
        </Card>
      )}

      {/* FACTS */}
      {tab === 'facts' && (
        <>
          <Card className="p-6 mb-8">
            <h2 className="font-display text-xl text-ink mb-5">New Bible Fact</h2>
            <form onSubmit={submitFact} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Title" required><input required value={factForm.title} onChange={(e) => setFactForm({ ...factForm, title: e.target.value })} className={inputCls} /></Field>
                <Field label="Category" required><input required value={factForm.category} onChange={(e) => setFactForm({ ...factForm, category: e.target.value })} className={inputCls} /></Field>
                <Field label="Bible reference" required><input required value={factForm.bible_reference} onChange={(e) => setFactForm({ ...factForm, bible_reference: e.target.value })} className={inputCls} /></Field>
                <Field label="Difficulty">
                  <select value={factForm.difficulty_level} onChange={(e) => setFactForm({ ...factForm, difficulty_level: e.target.value })} className={inputCls}>
                    <option>Beginner</option><option>Intermediate</option><option>Advanced</option>
                  </select>
                </Field>
              </div>
              <Field label="Content" required><textarea required value={factForm.content} onChange={(e) => setFactForm({ ...factForm, content: e.target.value })} rows={4} className={textareaCls} /></Field>
              <button type="submit" disabled={submitting} className={btn('primary', 'px-8 py-3')}>{submitting ? 'Publishing…' : 'Create Fact'}</button>
            </form>
          </Card>
          <Card className="divide-y divide-ink/5 overflow-hidden">
            {facts.length === 0 ? <p className="p-8 text-center text-ink/50 text-sm">No facts yet.</p> : facts.map((f) => (
              <div key={f.id} className="p-4 md:p-5 flex items-center gap-3">
                <div className="flex-1 min-w-0"><Badge tone="gold" className="mb-1.5">{f.category}</Badge><p className="font-medium text-ink">{f.title}</p></div>
                <RowActions onEdit={() => startEdit('facts', f)} onDelete={() => removeItem('facts', f.id, f.title)} />
              </div>
            ))}
          </Card>
        </>
      )}

      {/* PRAYERS */}
      {tab === 'prayers' && (
        <Card className="divide-y divide-ink/5 overflow-hidden">
          {prayers.length === 0 ? <p className="p-8 text-center text-ink/50 text-sm">No prayer requests yet.</p> : prayers.map((p) => (
            <div key={p.id} className="p-4 md:p-5">
              <div className="flex items-center gap-2 mb-2">
                <Badge tone={p.is_resolved ? 'green' : 'neutral'}>{p.is_resolved ? 'Answered' : 'Active'}</Badge>
                <span className="text-xs text-ink/40 ml-auto">{p.created_at ? new Date(p.created_at).toLocaleDateString() : ''}</span>
              </div>
              <p className="text-ink/80 text-sm leading-relaxed line-clamp-3">{p.content}</p>
              <p className="text-xs text-ink/45 mt-2">— {p.author || 'Anonymous'}</p>
            </div>
          ))}
        </Card>
      )}

      {/* TESTIMONIES */}
      {tab === 'testimonies' && (
        <Card className="divide-y divide-ink/5 overflow-hidden">
          {testimonies.length === 0 ? <p className="p-8 text-center text-ink/50 text-sm">No testimonies submitted yet.</p> : testimonies.map((t) => (
            <div key={t.id} className="p-4 md:p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <p className="font-medium text-ink">{t.title}</p>
                  {t.is_approved ? <Badge tone="green">Published</Badge> : <Badge tone="gold"><Clock className="w-3 h-3" />Pending</Badge>}
                  <Badge tone="neutral">{t.category}</Badge>
                </div>
                <p className="text-sm text-ink/60 line-clamp-2">{t.story}</p>
                <p className="text-xs text-ink/40 mt-1">{t.author} • {t.created_at ? new Date(t.created_at).toLocaleDateString() : ''}{t.media_url ? ' • has media' : ''}</p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button onClick={() => moderateTestimony(t.id, !t.is_approved)} className={t.is_approved ? btn('secondary', 'px-4 py-2') : btn('gold', 'px-4 py-2')}>
                  {t.is_approved ? 'Unpublish' : 'Approve'}
                </button>
                <button onClick={() => adminDeleteTestimony(t.id)} className="p-2.5 rounded-xl text-ink/40 hover:text-red-600 hover:bg-red-50 transition" aria-label="Delete"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* MUSIC */}
      {tab === 'music' && (
        <Card className="divide-y divide-ink/5 overflow-hidden">
          {songs.length === 0 ? <p className="p-8 text-center text-ink/50 text-sm">No songs uploaded yet.</p> : songs.map((s) => (
            <div key={s.id} className="p-4 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <p className="font-medium text-ink truncate">{s.title}</p>
                  {s.is_approved ? <Badge tone="green">Published</Badge> : <Badge tone="gold"><Clock className="w-3 h-3" />Pending</Badge>}
                  <Badge tone="neutral">{s.genre}</Badge>
                </div>
                <p className="text-sm text-ink/55 truncate">{s.artist} • shared by {s.uploader} • {s.play_count} plays</p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <audio src={s.audio_url} controls preload="none" className="h-9 w-40 hidden sm:block" />
                <button onClick={() => moderateSong(s.id, !s.is_approved)} className={s.is_approved ? btn('secondary', 'px-4 py-2') : btn('gold', 'px-4 py-2')}>
                  {s.is_approved ? 'Unpublish' : 'Approve'}
                </button>
                <button onClick={() => adminDeleteSong(s.id)} className="p-2.5 rounded-xl text-ink/40 hover:text-red-600 hover:bg-red-50 transition" aria-label="Delete"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* USERS */}
      {tab === 'users' && (
        <form onSubmit={(e) => { e.preventDefault(); searchUsers(userQuery); }} className="flex gap-2 mb-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink/35 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input value={userQuery} onChange={(e) => setUserQuery(e.target.value)} placeholder="Search by name or email…" className={`${inputCls} pl-10`} />
          </div>
          <button className={btn('primary', 'px-5')}>Search</button>
        </form>
      )}
      {tab === 'users' && (
        <Card className="divide-y divide-ink/5 overflow-hidden">
          {users.length === 0 ? <p className="p-8 text-center text-ink/50 text-sm">No users found.</p> : users.map((u) => (
            <div key={u.id} className="p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-cream transition">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${u.is_admin ? 'bg-gold/15 text-gold-deep' : 'bg-ink/5 text-ink/50'}`}>
                  {u.is_admin ? <UserCog className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-medium text-ink truncate">{u.username}</p>
                    {u.is_admin && <Badge tone="gold">Admin</Badge>}
                  </div>
                  <p className="text-sm text-ink/50 truncate">{u.email} • {u.faith_journey_stage || 'No stage'} • {u.streak_count || 0} day streak</p>
                </div>
              </div>
              <div className="flex gap-2 w-full sm:w-auto">
                {u.id !== meId && (
                  <button onClick={() => toggleAdmin(u)} className={btn('ghost', 'flex-1 sm:flex-none px-3 py-2 text-xs')}>
                    {u.is_admin ? <><ShieldOff className="w-4 h-4" /> Remove admin</> : <><ShieldCheck className="w-4 h-4" /> Make admin</>}
                  </button>
                )}
                {!u.is_admin && (
                  <button onClick={() => handleImpersonate(u.id)} className={btn('primary', 'flex-1 sm:flex-none px-4 py-2 text-xs')}>View as user</button>
                )}
              </div>
            </div>
          ))}
        </Card>
      )}
      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit">
        {editing && (
          <form onSubmit={saveEdit} className="space-y-4">
            {EDIT_FIELDS[editing.kind].map((f) => (
              <Field key={f.key} label={f.label}>
                {f.long ? (
                  <textarea rows={8} value={editing.values[f.key]} onChange={(e) => setEditing({ ...editing, values: { ...editing.values, [f.key]: e.target.value } })} className={textareaCls} />
                ) : (
                  <input type={f.type || 'text'} value={editing.values[f.key]} onChange={(e) => setEditing({ ...editing, values: { ...editing.values, [f.key]: e.target.value } })} className={inputCls} />
                )}
              </Field>
            ))}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className={btn('secondary', 'px-5 py-2.5')}>Cancel</button>
              <button type="submit" disabled={submitting} className={btn('primary', 'px-5 py-2.5')}>{submitting ? 'Saving…' : 'Save changes'}</button>
            </div>
          </form>
        )}
      </Modal>
    </PageShell>
  );
}
