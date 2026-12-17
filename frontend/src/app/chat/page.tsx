'use client';
/* Community Chat — one room for the whole community.
   Live over a websocket (several tabs/devices per person), with replies,
   reactions, "is typing", deleting your own messages (admins: any), date
   dividers, older history on demand, and Bible references that open the reader. */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { api, API_URL } from '@/lib/api';
import {
  AlertCircle, ArrowDown, CornerUpLeft, Download, FileText, Image as ImageIcon, Loader2,
  Paperclip, Send, SmilePlus, Trash2, Users, Video, WifiOff, X,
} from 'lucide-react';

interface ReplyRef { id: string; sender_name: string | null; snippet: string | null }

interface ChatMessage {
  id: string;
  sender_id: number;
  sender_name?: string | null;
  content: string;
  content_type: string;
  file_id?: string | null;
  file_url?: string | null;
  file_name?: string | null;
  file_size?: number | null;
  file_content_type?: string | null;
  file_available?: boolean;
  timestamp: string;
  reply_to?: ReplyRef | null;
  reactions?: Record<string, number[]>;
}

interface OnlineUser { user_id: number; username: string; is_admin?: boolean }
interface Me { id: number; username: string; is_admin: boolean }

const REACTIONS = ['🙏', '❤️', '🙌', '👍', '😊', '🔥'];
const MAX_LEN = 4000;
const CACHE_LIMIT = 150;
const GROUP_MS = 5 * 60 * 1000;

// Each signed-in person gets their own cache (it used to be shared, so a
// second account on the same browser saw the first one's messages).
const cacheKey = (uid: number) => `chat_cache_v2:${uid}`;

function wsBase(): string {
  if (process.env.NEXT_PUBLIC_WS_URL) return process.env.NEXT_PUBLIC_WS_URL;
  const url = new URL(API_URL, typeof window !== 'undefined' ? window.location.href : 'http://localhost');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.origin;
}

function formatSize(bytes?: number | null): string {
  if (!bytes) return '';
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

function dayLabel(d: Date): string {
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

const initials = (name?: string | null) => (name || '?').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();

// Extra names people type for books (the API supplies the official names).
const BOOK_ALIASES: Record<string, string> = {
  psalm: 'PSA', 'song of songs': 'SNG', songs: 'SNG', canticles: 'SNG', revelations: 'REV',
};

/* Turn text into nodes, linking Bible references (John 3:16, 1 Cor 13:4-7)
   to the reader and plain http(s) links to new tabs. */
function useLinkifier(bookIndex: Record<string, string>) {
  return useMemo(() => {
    const names = Object.keys(bookIndex).sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const refRe = names.length
      ? new RegExp(`\\b(${names.join('|')})\\.?\\s+(\\d{1,3})(?::(\\d{1,3})(?:\\s*[-–]\\s*(\\d{1,3}))?)?\\b`, 'gi')
      : null;
    const urlRe = /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)"'\]]/g;

    return (text: string): React.ReactNode[] => {
      type Hit = { start: number; end: number; node: React.ReactNode };
      const hits: Hit[] = [];
      for (const m of text.matchAll(urlRe)) {
        hits.push({
          start: m.index!, end: m.index! + m[0].length,
          node: <a key={`u${m.index}`} href={m[0]} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2 break-all">{m[0]}</a>,
        });
      }
      if (refRe) {
        for (const m of text.matchAll(refRe)) {
          const start = m.index!, end = start + m[0].length;
          if (hits.some((h) => start < h.end && end > h.start)) continue;
          const id = bookIndex[m[1].toLowerCase()];
          if (!id) continue;
          const href = `/bible?book=${id}&chapter=${m[2]}${m[3] ? `&verse=${m[3]}` : ''}`;
          hits.push({ start, end, node: <Link key={`r${start}`} href={href} className="font-medium underline decoration-gold/70 underline-offset-2 hover:decoration-2">{m[0]}</Link> });
        }
      }
      hits.sort((a, b) => a.start - b.start);
      const out: React.ReactNode[] = [];
      let pos = 0;
      for (const h of hits) {
        if (h.start > pos) out.push(text.slice(pos, h.start));
        out.push(h.node);
        pos = h.end;
      }
      if (pos < text.length) out.push(text.slice(pos));
      return out;
    };
  }, [bookIndex]);
}

export default function ChatPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [online, setOnline] = useState<OnlineUser[]>([]);
  const [typing, setTyping] = useState<Record<number, { name: string; until: number }>>({});
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null); // tapped message (touch screens)
  const [connState, setConnState] = useState<'connecting' | 'connected' | 'reconnecting' | 'closed'>('connecting');
  const [uploading, setUploading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showOnline, setShowOnline] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const [bookIndex, setBookIndex] = useState<Record<string, string>>({});
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [busyDownload, setBusyDownload] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryDelay = useRef(1000);
  const shouldReconnect = useRef(true);
  const listRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const lastTypingSent = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mediaUrlsRef = useRef<Record<string, string>>({});
  const meRef = useRef<Me | null>(null);
  useEffect(() => { meRef.current = me; }, [me]);
  useEffect(() => { mediaUrlsRef.current = mediaUrls; }, [mediaUrls]);

  const linkify = useLinkifier(bookIndex);

  const saveCache = useCallback((uid: number, list: ChatMessage[]) => {
    try { localStorage.setItem(cacheKey(uid), JSON.stringify(list.slice(-CACHE_LIMIT))); } catch { /* quota: fine */ }
  }, []);

  const scrollToBottom = (smooth = true) => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    setUnseen(0);
  };

  // ---- who am I, cached + server history, Bible book names ----
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let user: Me;
      try {
        user = await api.get('/users/me');
      } catch {
        if (!cancelled) router.replace('/');
        return;
      }
      if (cancelled) return;
      setMe({ id: user.id, username: user.username, is_admin: !!user.is_admin });
      try { localStorage.removeItem('chat_messages'); } catch { /* old shared cache */ }
      try {
        const cached: ChatMessage[] = JSON.parse(localStorage.getItem(cacheKey(user.id)) || '[]');
        if (cached.length) setMessages(cached);
      } catch { /* ignore */ }
      try {
        const data = await api.get('/api/chat/history?limit=60');
        if (cancelled) return;
        setMessages(data.messages || []);
        setHasMore(!!data.has_more);
        setCursor(data.next_cursor || null);
        saveCache(user.id, data.messages || []);
        requestAnimationFrame(() => scrollToBottom(false));
      } catch {
        setToast('Could not load messages. Showing what was saved on this device.');
      }
    })();
    fetch(`${API_URL}/api/bible/books`)
      .then((r) => (r.ok ? r.json() : []))
      .then((books: { bookid: string; name: string }[]) => {
        if (cancelled) return;
        const idx: Record<string, string> = { ...BOOK_ALIASES };
        for (const b of books) idx[b.name.toLowerCase()] = b.bookid;
        setBookIndex(idx);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [router, saveCache]);

  // ---- websocket with backoff; reconnects when the tab/network comes back ----
  useEffect(() => {
    if (!me) return;
    shouldReconnect.current = true;

    const handleFrame = (data: { type: string } & Record<string, unknown>) => {
      switch (data.type) {
        case 'system':
          if (Array.isArray(data.online)) setOnline(data.online as OnlineUser[]);
          return;
        case 'presence':
          setOnline((data.online as OnlineUser[]) || []);
          return;
        case 'typing': {
          const uid = data.user_id as number;
          setTyping((t) => ({ ...t, [uid]: { name: data.username as string, until: Date.now() + 4000 } }));
          return;
        }
        case 'error':
          setToast(data.content as string);
          return;
        case 'reactions':
          setMessages((prev) => prev.map((m) => (m.id === data.id ? { ...m, reactions: data.reactions as Record<string, number[]> } : m)));
          return;
        case 'deleted':
          setMessages((prev) => {
            const next = prev
              .filter((m) => m.id !== data.id)
              .map((m): ChatMessage => (m.reply_to && m.reply_to.id === data.id ? { ...m, reply_to: { ...m.reply_to, snippet: null } } : m));
            saveCache(me.id, next);
            return next;
          });
          return;
        case 'chat_message': {
          const msg = data as unknown as ChatMessage;
          setTyping((t) => { const n = { ...t }; delete n[msg.sender_id]; return n; });
          setMessages((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev;
            const next = [...prev, msg];
            saveCache(me.id, next);
            return next;
          });
          if (msg.sender_id === me.id || atBottomRef.current) requestAnimationFrame(() => scrollToBottom());
          else setUnseen((n) => n + 1);
          return;
        }
      }
    };

    const connect = () => {
      const token = localStorage.getItem('token');
      if (!token || !shouldReconnect.current) return;
      setConnState((s) => (s === 'connected' ? s : retryDelay.current > 1000 ? 'reconnecting' : 'connecting'));
      const socket = new WebSocket(`${wsBase()}/ws/chat/${me.id}?token=${encodeURIComponent(token)}`);
      wsRef.current = socket;
      socket.onopen = () => { setConnState('connected'); retryDelay.current = 1000; };
      socket.onmessage = (event) => {
        try { handleFrame(JSON.parse(event.data)); } catch { /* ignore bad frame */ }
      };
      socket.onclose = (event) => {
        if (wsRef.current === socket) wsRef.current = null;
        if (!shouldReconnect.current) return;
        if (event.code === 4001 || event.code === 4003) {
          setConnState('closed');
          setToast('Your session expired. Please sign in again.');
          return;
        }
        setConnState('reconnecting');
        reconnectTimer.current = setTimeout(connect, retryDelay.current);
        retryDelay.current = Math.min(retryDelay.current * 2, 30000);
      };
    };

    const reconnectNow = () => {
      if (wsRef.current || !shouldReconnect.current) return;
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      retryDelay.current = 1000;
      connect();
    };
    const onVisible = () => { if (document.visibilityState === 'visible') reconnectNow(); };

    connect();
    window.addEventListener('online', reconnectNow);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      shouldReconnect.current = false;
      window.removeEventListener('online', reconnectNow);
      document.removeEventListener('visibilitychange', onVisible);
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [me, saveCache]);

  // expire "is typing" hints
  useEffect(() => {
    const t = setInterval(() => {
      setTyping((cur) => {
        const now = Date.now();
        const live = Object.fromEntries(Object.entries(cur).filter(([, v]) => v.until > now));
        return Object.keys(live).length === Object.keys(cur).length ? cur : live;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // free image/video blobs when leaving
  useEffect(() => () => { Object.values(mediaUrlsRef.current).forEach((u) => URL.revokeObjectURL(u)); }, []);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (atBottomRef.current && unseen) setUnseen(0);
  };

  // ---- older history (keeps your scroll position) ----
  const loadOlder = async () => {
    if (!cursor || loadingOlder) return;
    setLoadingOlder(true);
    const el = listRef.current;
    const prevHeight = el?.scrollHeight || 0;
    try {
      const data = await api.get(`/api/chat/history?limit=60&before=${encodeURIComponent(cursor)}`);
      setMessages((prev) => {
        const ids = new Set(prev.map((m) => m.id));
        return [...(data.messages || []).filter((m: ChatMessage) => !ids.has(m.id)), ...prev];
      });
      setHasMore(!!data.has_more);
      setCursor(data.next_cursor || null);
      requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - prevHeight; });
    } catch {
      setToast('Could not load earlier messages.');
    } finally {
      setLoadingOlder(false);
    }
  };

  // ---- sending ----
  const socketReady = () => {
    const s = wsRef.current;
    if (!s || s.readyState !== WebSocket.OPEN) {
      setToast('Not connected yet. Reconnecting…');
      return null;
    }
    return s;
  };

  const sendMessage = () => {
    const text = draft.trim();
    if (!text || !me) return;
    if (text.length > MAX_LEN) { setToast(`Messages can be up to ${MAX_LEN} characters.`); return; }
    const s = socketReady();
    if (!s) return;
    s.send(JSON.stringify({ content: text, reply_to: replyTo?.id ?? null }));
    setDraft('');
    setReplyTo(null);
    lastTypingSent.current = 0;
    requestAnimationFrame(() => { if (inputRef.current) inputRef.current.style.height = 'auto'; });
  };

  const onDraftChange = (value: string) => {
    setDraft(value);
    const el = inputRef.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; }
    const now = Date.now();
    if (value.trim() && now - lastTypingSent.current > 3000) {
      const s = wsRef.current;
      if (s && s.readyState === WebSocket.OPEN) { s.send(JSON.stringify({ type: 'typing' })); lastTypingSent.current = now; }
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const data = await api.upload('/api/chat/upload', file);
      const s = socketReady();
      if (!s) return;
      s.send(JSON.stringify({ content: draft.trim().slice(0, MAX_LEN), file_id: data.file_id, reply_to: replyTo?.id ?? null }));
      setDraft('');
      setReplyTo(null);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const react = async (msg: ChatMessage, emoji: string) => {
    setPickerFor(null);
    try {
      const res = await api.post(`/api/chat/messages/${msg.id}/reactions`, { emoji });
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, reactions: res.reactions } : m)));
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not react.');
    }
  };

  const remove = async (msg: ChatMessage) => {
    if (!confirm(msg.sender_id === me?.id ? 'Delete this message for everyone?' : 'Delete this message (moderation)?')) return;
    try {
      await api.del(`/api/chat/messages/${msg.id}`);
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not delete.');
    }
  };

  const jumpTo = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) { setToast('That message is further back. Load earlier messages to see it.'); return; }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-gold');
    setTimeout(() => el.classList.remove('ring-2', 'ring-gold'), 1500);
  };

  // ---- files ----
  const fetchFileBlob = useCallback(async (fileUrl: string): Promise<Blob> => {
    const token = localStorage.getItem('token') || '';
    const res = await fetch(`${API_URL}${fileUrl}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      throw new Error(detail.detail || 'This file is no longer available');
    }
    return res.blob();
  }, []);

  const downloadFile = async (msg: ChatMessage) => {
    if (!msg.file_url) return;
    try {
      setBusyDownload(msg.id);
      const blob = await fetchFileBlob(msg.file_url);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = msg.file_name || 'download';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setBusyDownload(null);
    }
  };

  // Image/video previews need the auth header, so fetch them as blobs.
  useEffect(() => {
    const todo = messages.filter((m) =>
      m.file_url && m.file_available !== false && /^(image|video)\//.test(m.file_content_type || '') && !mediaUrlsRef.current[m.id]);
    if (!todo.length) return;
    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      for (const m of todo) {
        try {
          const blob = await fetchFileBlob(m.file_url!);
          if (cancelled) return;
          next[m.id] = URL.createObjectURL(blob);
        } catch {
          if (!cancelled) setMessages((prev) => prev.map((p) => (p.id === m.id ? { ...p, file_available: false } : p)));
        }
      }
      if (!cancelled && Object.keys(next).length) setMediaUrls((prev) => ({ ...prev, ...next }));
    })();
    return () => { cancelled = true; };
  }, [messages, fetchFileBlob]);

  const fileIcon = (t?: string | null) =>
    t?.startsWith('image/') ? <ImageIcon className="w-5 h-5" /> : t?.startsWith('video/') ? <Video className="w-5 h-5" /> : <FileText className="w-5 h-5" />;

  const typingNames = Object.values(typing).map((t) => t.name);
  const statusLine =
    connState !== 'connected'
      ? connState === 'connecting' ? 'Connecting…' : connState === 'reconnecting' ? 'Reconnecting…' : 'Disconnected'
      : typingNames.length
        ? `${typingNames.slice(0, 2).join(' and ')}${typingNames.length > 2 ? ' and others' : ''} ${typingNames.length === 1 ? 'is' : 'are'} typing…`
        : `${online.length} online`;

  const onlinePanel = (
    <>
      <div className="flex items-center justify-between px-4 py-4 border-b border-ink/10">
        <h2 className="font-display text-lg text-ink flex items-center gap-2"><Users className="w-5 h-5" /> Online</h2>
        <button onClick={() => setShowOnline(false)} className="lg:hidden p-2 text-ink/50" aria-label="Close online list"><X className="w-5 h-5" /></button>
      </div>
      <p className="px-4 py-2 text-xs text-ink/50">{online.length} {online.length === 1 ? 'person' : 'people'} here now</p>
      <ul className="flex-1 overflow-y-auto px-2 pb-4 space-y-0.5">
        {online.map((u) => (
          <li key={u.user_id} className={`flex items-center gap-3 px-2 py-2 rounded-xl ${u.user_id === me?.id ? 'bg-gold/10' : ''}`}>
            <span className="relative w-8 h-8 rounded-full bg-ink text-cream text-xs font-semibold flex items-center justify-center flex-shrink-0">
              {initials(u.username)}
              <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm text-ink truncate">{u.username}{u.user_id === me?.id ? ' (you)' : ''}</span>
              {u.is_admin && <span className="block text-[11px] text-gold-deep">Admin</span>}
            </span>
          </li>
        ))}
      </ul>
    </>
  );

  return (
    <div className="flex min-h-screen bg-parchment">
      <Sidebar />
      <div className="flex-1 md:ml-64 pt-14 md:pt-0 flex h-[100dvh] min-w-0">
        {/* conversation */}
        <section className="flex-1 flex flex-col min-w-0 bg-cream">
          <header className="bg-white border-b border-ink/10 px-4 py-3 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <h1 className="font-display text-lg text-ink">Community Chat</h1>
              <p className={`text-xs flex items-center gap-1 truncate ${connState === 'connected' ? (typingNames.length ? 'text-gold-deep' : 'text-ink/50') : 'text-red-500'}`}>
                {connState !== 'connected' && <WifiOff className="w-3 h-3" />}
                {statusLine}
              </p>
            </div>
            <button
              onClick={() => setShowOnline(true)}
              className="lg:hidden relative p-2 rounded-full bg-parchment text-ink/70"
              aria-label="Show who is online"
            >
              <Users className="w-5 h-5" />
              {online.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-gold text-[10px] text-night flex items-center justify-center">{online.length}</span>
              )}
            </button>
          </header>

          <div ref={listRef} onScroll={onScroll} className="relative flex-1 overflow-y-auto overflow-x-hidden px-3 md:px-6 py-4" onClick={() => { setPickerFor(null); setSelected(null); }}>
            {hasMore && (
              <div className="flex justify-center mb-4">
                <button onClick={loadOlder} disabled={loadingOlder} className="text-xs font-medium px-3 py-1.5 rounded-full bg-white border border-ink/10 text-ink/60 hover:text-ink">
                  {loadingOlder ? 'Loading…' : 'Load earlier messages'}
                </button>
              </div>
            )}
            {messages.length === 0 && (
              <div className="text-center text-sm text-ink/45 py-16">No messages yet. Say hello and encourage someone today!</div>
            )}

            {messages.map((msg, i) => {
              const prev = messages[i - 1];
              const time = new Date(msg.timestamp);
              const newDay = !prev || new Date(prev.timestamp).toDateString() !== time.toDateString();
              const grouped = !newDay && prev && prev.sender_id === msg.sender_id && time.getTime() - new Date(prev.timestamp).getTime() < GROUP_MS && !msg.reply_to;
              const mine = msg.sender_id === me?.id;
              const canDelete = mine || !!me?.is_admin;
              const reactions = Object.entries(msg.reactions || {}).filter(([, ids]) => ids.length);
              return (
                <Fragment key={msg.id}>
                  {newDay && (
                    <div className="flex items-center gap-3 my-4" role="separator">
                      <span className="flex-1 h-px bg-ink/10" />
                      <span className="text-[11px] font-medium text-ink/45">{dayLabel(time)}</span>
                      <span className="flex-1 h-px bg-ink/10" />
                    </div>
                  )}
                  <div className={`group flex gap-2 ${mine ? 'justify-end' : 'justify-start'} ${grouped ? 'mt-0.5' : 'mt-3'}`}>
                    {!mine && (
                      <span className={`w-8 h-8 rounded-full bg-gold/20 text-gold-deep text-xs font-semibold flex items-center justify-center flex-shrink-0 ${grouped ? 'invisible' : ''}`}>
                        {initials(msg.sender_name)}
                      </span>
                    )}
                    <div className={`relative min-w-0 max-w-[85%] md:max-w-[65%] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                      {!mine && !grouped && <span className="text-xs font-medium text-ink/60 mb-0.5 ml-1">{msg.sender_name || `User #${msg.sender_id}`}</span>}
                      <div
                        id={`msg-${msg.id}`}
                        onClick={(e) => { e.stopPropagation(); setSelected(selected === msg.id ? null : msg.id); }}
                        className={`max-w-full min-w-0 overflow-hidden rounded-2xl px-3.5 py-2.5 transition-shadow ${mine ? 'bg-ink text-cream rounded-br-md' : 'bg-white border border-ink/10 text-ink rounded-bl-md'}`}
                      >
                        {msg.reply_to && (
                          <button
                            onClick={() => jumpTo(msg.reply_to!.id)}
                            className={`block w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg border-l-2 border-gold text-xs ${mine ? 'bg-white/10' : 'bg-parchment'}`}
                          >
                            <span className="block font-semibold opacity-80">{msg.reply_to.sender_name || 'Someone'}</span>
                            <span className="block opacity-70 truncate">{msg.reply_to.snippet ?? 'Original message was deleted'}</span>
                          </button>
                        )}

                        {msg.content_type === 'file' && msg.file_url && (
                          msg.file_available === false ? (
                            <div className="mb-1.5 p-3 rounded-lg bg-black/5 flex items-center gap-2 text-xs opacity-70">
                              <AlertCircle className="w-4 h-4 flex-shrink-0" /> This file is no longer available
                            </div>
                          ) : mediaUrls[msg.id] && (msg.file_content_type || '').startsWith('image/') ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={mediaUrls[msg.id]} alt={msg.file_name || ''} className="rounded-lg max-h-72 w-full object-cover mb-1.5 cursor-pointer" onClick={() => downloadFile(msg)} />
                          ) : mediaUrls[msg.id] && (msg.file_content_type || '').startsWith('video/') ? (
                            <video src={mediaUrls[msg.id]} controls className="rounded-lg max-h-72 w-full mb-1.5" />
                          ) : (
                            <div className={`mb-1.5 p-3 rounded-lg flex items-center gap-3 ${mine ? 'bg-white/10' : 'bg-parchment'}`}>
                              {fileIcon(msg.file_content_type)}
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium truncate">{msg.file_name}</p>
                                <p className="text-xs opacity-70">{formatSize(msg.file_size)}</p>
                              </div>
                              <button onClick={() => downloadFile(msg)} disabled={busyDownload === msg.id} className="p-2 rounded-lg hover:bg-black/10 transition disabled:opacity-50" aria-label={`Download ${msg.file_name}`}>
                                {busyDownload === msg.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                              </button>
                            </div>
                          )
                        )}
                        {msg.content && <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">{linkify(msg.content)}</p>}
                        <p className={`text-[10px] mt-1 text-right ${mine ? 'text-cream/50' : 'text-ink/35'}`}>
                          {time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>

                      {reactions.length > 0 && (
                        <div className={`flex flex-wrap gap-1 mt-1 ${mine ? 'justify-end' : ''}`}>
                          {reactions.map(([emoji, ids]) => {
                            const mineReacted = !!me && ids.includes(me.id);
                            return (
                              <button
                                key={emoji}
                                onClick={(e) => { e.stopPropagation(); react(msg, emoji); }}
                                aria-pressed={mineReacted}
                                className={`text-xs px-2 py-0.5 rounded-full border transition ${mineReacted ? 'bg-gold/15 border-gold/50 text-ink' : 'bg-white border-ink/10 text-ink/70 hover:border-ink/25'}`}
                              >
                                {emoji} {ids.length}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* actions: beside the bubble on hover/focus (desktop); under it when tapped (phones) */}
                      <div className={`hidden md:flex absolute top-1 ${mine ? '-left-2 -translate-x-full' : '-right-2 translate-x-full'} items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition`}>
                        <button onClick={(e) => { e.stopPropagation(); setReplyTo(msg); inputRef.current?.focus(); }} className="p-1.5 rounded-full bg-white border border-ink/10 text-ink/55 hover:text-ink" aria-label="Reply">
                          <CornerUpLeft className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={(e) => { e.stopPropagation(); setPickerFor(pickerFor === msg.id ? null : msg.id); }} className="p-1.5 rounded-full bg-white border border-ink/10 text-ink/55 hover:text-ink" aria-label="React">
                          <SmilePlus className="w-3.5 h-3.5" />
                        </button>
                        {canDelete && (
                          <button onClick={(e) => { e.stopPropagation(); remove(msg); }} className="p-1.5 rounded-full bg-white border border-ink/10 text-ink/55 hover:text-red-600" aria-label="Delete message">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {selected === msg.id && (
                        <div className={`md:hidden flex items-center gap-1 mt-1 ${mine ? 'justify-end' : ''}`}>
                          <button onClick={(e) => { e.stopPropagation(); setReplyTo(msg); inputRef.current?.focus(); }} className="p-1.5 rounded-full bg-white border border-ink/10 text-ink/55 hover:text-ink" aria-label="Reply">
                          <CornerUpLeft className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={(e) => { e.stopPropagation(); setPickerFor(pickerFor === msg.id ? null : msg.id); }} className="p-1.5 rounded-full bg-white border border-ink/10 text-ink/55 hover:text-ink" aria-label="React">
                          <SmilePlus className="w-3.5 h-3.5" />
                        </button>
                        {canDelete && (
                          <button onClick={(e) => { e.stopPropagation(); remove(msg); }} className="p-1.5 rounded-full bg-white border border-ink/10 text-ink/55 hover:text-red-600" aria-label="Delete message">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        </div>
                      )}
                      {pickerFor === msg.id && (
                        <div onClick={(e) => e.stopPropagation()} className={`absolute z-10 -top-11 ${mine ? 'right-0' : 'left-0'} flex gap-1 bg-white border border-ink/10 rounded-full shadow-lg px-2 py-1`}>
                          {REACTIONS.map((em) => (
                            <button key={em} onClick={() => react(msg, em)} className="text-lg w-8 h-8 rounded-full hover:bg-ink/5 hover:scale-110 transition" aria-label={`React ${em}`}>{em}</button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </Fragment>
              );
            })}
          </div>

          {unseen > 0 && (
            <div className="relative">
              <button
                onClick={() => scrollToBottom()}
                className="absolute -top-14 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-4 py-2 rounded-full bg-ink text-cream text-xs font-medium shadow-lg"
              >
                <ArrowDown className="w-3.5 h-3.5" /> {unseen} new {unseen === 1 ? 'message' : 'messages'}
              </button>
            </div>
          )}

          {/* composer */}
          <div className="bg-white border-t border-ink/10 px-3 md:px-6 py-3">
            {replyTo && (
              <div className="flex items-center gap-3 mb-2 px-3 py-2 rounded-xl bg-parchment border-l-2 border-gold">
                <CornerUpLeft className="w-4 h-4 text-gold-deep flex-shrink-0" />
                <div className="flex-1 min-w-0 text-xs">
                  <p className="font-semibold text-ink/70">Replying to {replyTo.sender_id === me?.id ? 'yourself' : replyTo.sender_name}</p>
                  <p className="text-ink/55 truncate">{replyTo.content || replyTo.file_name || 'Attachment'}</p>
                </div>
                <button onClick={() => setReplyTo(null)} className="p-1 text-ink/40 hover:text-ink" aria-label="Cancel reply"><X className="w-4 h-4" /></button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                onChange={handleFileUpload}
                className="hidden"
                accept="image/*,video/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.mp3,.wav,.ogg,.txt,.md,.json"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || connState !== 'connected'}
                className="p-3 rounded-full bg-parchment text-ink/70 hover:bg-gold/10 transition disabled:opacity-50 flex-shrink-0"
                aria-label="Attach file"
              >
                {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Paperclip className="w-5 h-5" />}
              </button>
              <div className="flex-1 min-w-0">
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={draft}
                  onChange={(e) => onDraftChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendMessage(); }
                    if (e.key === 'Escape') setReplyTo(null);
                  }}
                  maxLength={MAX_LEN}
                  placeholder={connState === 'connected' ? 'Write a message…' : 'Reconnecting…'}
                  title="Enter to send, Shift+Enter for a new line"
                  className="w-full resize-none px-4 py-3 rounded-2xl border border-ink/15 text-[15px] leading-snug focus:outline-none focus:border-gold focus:ring-1 focus:ring-gold max-h-40"
                  aria-label="Message"
                />
                {draft.length > MAX_LEN - 300 && (
                  <p className="text-[11px] text-ink/45 text-right mt-0.5">{draft.length}/{MAX_LEN}</p>
                )}
              </div>
              <button
                onClick={sendMessage}
                disabled={!draft.trim() || connState !== 'connected'}
                className="p-3 rounded-full bg-gold text-night hover:bg-gold/85 transition disabled:opacity-50 flex-shrink-0"
                aria-label="Send message"
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
          </div>
        </section>

        {/* who's online: column on large screens, drawer on smaller ones */}
        <aside className="hidden lg:flex w-64 flex-col bg-white border-l border-ink/10">{onlinePanel}</aside>
        {showOnline && (
          <div className="lg:hidden fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setShowOnline(false)}>
            <aside className="w-72 max-w-[85vw] h-full bg-white flex flex-col" onClick={(e) => e.stopPropagation()}>{onlinePanel}</aside>
          </div>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] bg-ink text-cream text-sm px-4 py-2.5 rounded-full shadow-lg" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
