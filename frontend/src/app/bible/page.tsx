'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import Sidebar from '@/components/Sidebar';
import ChapterNotes from '@/components/ChapterNotes';
import type { PassageTarget } from '@/lib/scripture';
import VoiceStudio, { type VoiceStatus } from '@/components/VoiceStudio';
import { api } from '@/lib/api';
import { browserTimezone } from '@/lib/push';
import Link from 'next/link';
import {
  BookOpen, Play, Pause, Square, Volume2, Settings2, ChevronDown,
  StickyNote, Trash2, Moon, SkipBack, SkipForward, Headphones, AudioLines, Check,
} from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8002';

// BSB = modern English (default). KJV = matches the narrator recordings.
type Translation = 'BSB' | 'KJV';
// narrator = KJV recordings, tts = browser speech, myvoice = the reader's AI voice clone
type AudioMode = 'narrator' | 'tts' | 'myvoice';
const TRANSLATIONS: { id: Translation; label: string }[] = [
  { id: 'BSB', label: 'BSB' },
  { id: 'KJV', label: 'KJV' },
];
const TRANSLATION_KEY = 'bible:translation';
const AUTO_CONTINUE_KEY = 'bible:autoContinue';
const readSavedTranslation = (): Translation => {
  try {
    return localStorage.getItem(TRANSLATION_KEY) === 'KJV' ? 'KJV' : 'BSB';
  } catch {
    return 'BSB';
  }
};

interface Book {
  bookid: string;
  name: string;
  chapters: number;
}

interface Verse {
  pk: string;
  verse: number;
  text: string;
}

interface Highlight {
  id: number;
  color: string;
  note: string | null;
  verse_start: number;
  verse_end: number;
}

// Marker-pen palette: key is stored server-side, values are the ink.
const MARKER: Record<string, string> = {
  yellow: 'rgba(253, 230, 138, 0.85)',
  green: 'rgba(187, 247, 208, 0.85)',
  blue: 'rgba(191, 219, 254, 0.85)',
  pink: 'rgba(251, 207, 232, 0.85)',
  orange: 'rgba(254, 215, 170, 0.85)',
  purple: 'rgba(221, 214, 254, 0.85)',
};

// Public-domain KJV chapter recordings. The host is configurable
// (NEXT_PUBLIC_BIBLE_AUDIO_BASE_URL) so a moved or blocked host is a config
// change, not a code change. Files: {base}/{BOOK}/{BOOK}_{NNN}.MP3, using the
// same USFX book ids as helloao (GEN, JHN, 1CO...). Falls back to TTS on error.
const NARRATOR_BASE_URL = (
  process.env.NEXT_PUBLIC_BIBLE_AUDIO_BASE_URL ||
  'https://static.speakingbible.com/audio/b567d32458d0dbad0cd16493f0145c54/kjv'
).replace(/\/+$/, '');

function narratorUrl(bookId: string, chapter: number): string {
  const b = bookId.toUpperCase();
  return `${NARRATOR_BASE_URL}/${b}/${b}_${String(chapter).padStart(3, '0')}.MP3`;
}

function cleanVerseText(raw: string): string {
  return raw
    .replace(/<S>\d+<\/S>/g, '')
    .replace(/<sup>.*?<\/sup>/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const getToken = () => (typeof window !== 'undefined' ? localStorage.getItem('token') : null);

export default function BibleReader() {
  const [books, setBooks] = useState<Book[]>([]);
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [chapter, setChapter] = useState<number | null>(null);
  const [verses, setVerses] = useState<Verse[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showBookPicker, setShowBookPicker] = useState(false);
  const [translation, setTranslation] = useState<Translation>('BSB');

  // ---- highlighting ----
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [selStart, setSelStart] = useState<number | null>(null);
  const [selEnd, setSelEnd] = useState<number | null>(null);
  const [editTargetId, setEditTargetId] = useState<number | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');

  // ---- audio (shared) ----
  // The narrator reads KJV, so it is only offered while KJV text is shown.
  const [mode, setMode] = useState<AudioMode>('tts');
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null);
  const [voiceStudioOpen, setVoiceStudioOpen] = useState(false);
  const [voicePreparing, setVoicePreparing] = useState(false);
  // Opened from a reading plan (/bible?...&plan=gospels-30&day=3)
  const [planCtx, setPlanCtx] = useState<{
    planId: string; title: string; day: number; label: string; done: boolean;
    readings: { book_id: string; book_name: string; chapter: number }[];
  } | null>(null);
  const [planSaving, setPlanSaving] = useState(false);
  // where to come back to after following a link from the notes
  const [returnTo, setReturnTo] = useState<{ book: string; chapter: number; label: string; scrollY: number } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentVerseIndex, setCurrentVerseIndex] = useState(0);
  const [speechRate, setSpeechRate] = useState(1);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [sleepMin, setSleepMin] = useState<number | null>(null);
  const [toast, setToast] = useState('');
  // Playback stays inside the chapter you chose. When it ends we ask before
  // moving on, unless the reader opted into auto-continue in settings.
  const [autoContinue, setAutoContinue] = useState(false);
  const [chapterDone, setChapterDone] = useState(false);

  const synth = useRef<SpeechSynthesis | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const resumeAfterLoad = useRef(false); // auto-advance keeps playing after a chapter swap
  const sleepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Refs mirror state so callbacks captured by timers/handlers never read stale values
  const versesRef = useRef<Verse[]>([]);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const rateRef = useRef(1);
  const jumpVerseRef = useRef<number | null>(null); // verse to scroll to after a /highlights jump link
  // Latest stepChapter for audio callbacks (onend/onEnded) created on older renders.
  const stepChapterRef = useRef<(delta: number) => boolean>(() => false);
  const autoContinueRef = useRef(false);
  useEffect(() => { autoContinueRef.current = autoContinue; }, [autoContinue]);
  useEffect(() => { versesRef.current = verses; }, [verses]);
  useEffect(() => { voiceRef.current = selectedVoice; }, [selectedVoice]);
  useEffect(() => { rateRef.current = speechRate; }, [speechRate]);

  const pendingScrollY = useRef<number | null>(null);
  const jumpToVerse = (v: number) =>
    document.getElementById(`v-${v}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  // open a passage from the notes right here in the reader
  const openPassage = (p: PassageTarget) => {
    if (p.book_id === selectedBookId && p.chapter === chapter) {
      if (p.verse) jumpToVerse(p.verse);
      return;
    }
    const current = books.find((b) => b.bookid === selectedBookId);
    if (selectedBookId && chapter !== null) {
      setReturnTo((prev) => prev ?? { book: selectedBookId, chapter, label: `${current?.name ?? selectedBookId} ${chapter}`, scrollY: window.scrollY });
    }
    jumpVerseRef.current = p.verse ?? null;
    setSelectedBookId(p.book_id);
    setChapter(p.chapter);
    if (!p.verse) window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      window.history.pushState(null, '', `/bible?book=${p.book_id}&chapter=${p.chapter}${p.verse ? `&verse=${p.verse}` : ''}`);
    } catch { /* ignore */ }
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  // Init speech synthesis + voice list (narrator events live on the <audio> element)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    synth.current = window.speechSynthesis;

    const loadVoices = () => {
      const available = synth.current?.getVoices() || [];
      setVoices(available);
      const englishVoice = available.find((v) => v.lang.startsWith('en'));
      if (englishVoice) setSelectedVoice(englishVoice);
    };
    loadVoices();
    if (speechSynthesis.onvoiceschanged !== undefined) {
      speechSynthesis.onvoiceschanged = loadVoices;
    }

    return () => synth.current?.cancel();
  }, []);

  // 0. Deep links from other pages: /bible?book=JHN&chapter=3&verse=16
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linked = params.get('translation')?.toUpperCase();
    const initial: Translation = linked === 'KJV' || linked === 'BSB' ? linked : readSavedTranslation();
    setTranslation(initial);
    setMode(initial === 'KJV' ? 'narrator' : 'tts');
    try { setAutoContinue(localStorage.getItem(AUTO_CONTINUE_KEY) === '1'); } catch {}
    const planId = params.get('plan');
    const planDay = Number(params.get('day'));
    if (planId && Number.isInteger(planDay) && planDay > 0) {
      const token = getToken();
      fetch(`${API_URL}/api/plans/${encodeURIComponent(planId)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
        .then((r) => (r.ok ? r.json() : null))
        .then((plan) => {
          const d = plan?.schedule?.find((x: { day: number }) => x.day === planDay);
          if (d) setPlanCtx({ planId, title: plan.title, day: d.day, label: d.label, done: !!d.done, readings: d.readings });
        })
        .catch(() => {});
    }
    const b = params.get('book');
    const c = params.get('chapter');
    if (!b || !c) return;
    const ch = Number(c);
    if (!Number.isInteger(ch) || ch < 1) return;
    jumpVerseRef.current = Number(params.get('verse')) || null;
    setSelectedBookId(b.toUpperCase());
    setChapter(ch);
  }, []);

  // AI voice availability for the signed-in reader
  useEffect(() => {
    if (!getToken()) return;
    let cancelled = false;
    api.get('/api/voice/status')
      .then((s: VoiceStatus) => { if (!cancelled) setVoiceStatus(s); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // 1. Fetch the list of books on mount
  useEffect(() => {
    const fetchBooks = async () => {
      try {
        const res = await fetch(`${API_URL}/api/bible/books?translation=${translation}`);
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) setBooks(data);
      } catch (err) {
        console.error('Failed to fetch books', err);
      }
    };
    fetchBooks();
  }, [translation]);

  // 2. Fetch verses whenever book + chapter are both chosen
  useEffect(() => {
    if (selectedBookId === null || chapter === null) return;

    const fetchChapter = async () => {
      setLoading(true);
      setError('');
      setChapterDone(false);
      setVerses([]);
      setSelStart(null);
      setSelEnd(null);
      setEditTargetId(null);
      // capture before stopAllAudio() resets it
      const shouldResume = resumeAfterLoad.current;
      resumeAfterLoad.current = false;
      stopAllAudio();
      try {
        const res = await fetch(`${API_URL}/api/bible/chapter/${selectedBookId}/${chapter}?translation=${translation}`);
        if (!res.ok) throw new Error('Chapter not found');
        const data = await res.json();
        if (Array.isArray(data)) {
          setVerses(data);
          // remember where you stopped (Continue reading) + count today for the streak
          if (getToken()) {
            api.post('/users/me/reading', { translation, book_id: selectedBookId, chapter, timezone: browserTimezone() }).catch(() => {});
          }
          if (jumpVerseRef.current) {
            const target = jumpVerseRef.current;
            jumpVerseRef.current = null;
            setTimeout(() => {
              document.getElementById(`v-${target}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 150);
          }
          if (pendingScrollY.current !== null) {
            const y = pendingScrollY.current;
            pendingScrollY.current = null;
            setTimeout(() => window.scrollTo({ top: y, behavior: "smooth" }), 700);
          }
          if (shouldResume) {
            setTimeout(() => startPlayback(), 400);
          }
        } else {
          setError('No verses found for this chapter.');
        }
      } catch (err) {
        console.error('Failed to fetch chapter', err);
        setError('Could not load this chapter. Please try another.');
      } finally {
        setLoading(false);
      }
    };
    fetchChapter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBookId, chapter, translation]);

  // 3. Load this chapter's highlights (cache-first for instant paint)
  const hlCacheKey = `hl:${translation}:${selectedBookId}:${chapter}`;
  useEffect(() => {
    if (!selectedBookId || chapter === null || !getToken()) {
      setHighlights([]);
      return;
    }
    try {
      const cached = localStorage.getItem(hlCacheKey);
      if (cached) setHighlights(JSON.parse(cached));
    } catch {}
    fetch(`${API_URL}/api/bible/highlights?book=${selectedBookId}&chapter=${chapter}&translation=${translation}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Highlight[]) => {
        setHighlights(rows);
        try { localStorage.setItem(hlCacheKey, JSON.stringify(rows)); } catch {}
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBookId, chapter, translation]);

  const selectedBook = books.find((b) => b.bookid === selectedBookId);

  const pickBook = (bookId: string) => {
    setSelectedBookId(bookId);
    setChapter(null);
    setShowBookPicker(false);
  };

  const pickChapter = (num: number) => setChapter(num);

  // ---------- chapter stepping across book boundaries ----------
  // Returns true when the position actually moved (used by auto-advance).
  const stepChapter = useCallback((delta: number): boolean => {
    if (!selectedBookId || chapter === null || books.length === 0) return false;
    const bookIdx = books.findIndex((b) => b.bookid === selectedBookId);
    let nextBookIdx = bookIdx;
    let nextChapter = chapter + delta;
    if (nextChapter < 1) {
      nextBookIdx = bookIdx - 1;
      if (nextBookIdx < 0) return false;
      nextChapter = books[nextBookIdx].chapters;
    } else if (nextChapter > (books[bookIdx]?.chapters ?? 1)) {
      nextBookIdx = bookIdx + 1;
      if (nextBookIdx >= books.length) return false;
      nextChapter = 1;
    }
    setSelectedBookId(books[nextBookIdx].bookid);
    setChapter(nextChapter);
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBookId, chapter, books]);
  useEffect(() => { stepChapterRef.current = stepChapter; }, [stepChapter]);

  // Where "next chapter" would go, for the end-of-chapter prompt.
  const nextChapterLabel = (): string | null => {
    if (!selectedBookId || chapter === null || books.length === 0) return null;
    const idx = books.findIndex((b) => b.bookid === selectedBookId);
    if (idx < 0) return null;
    if (chapter < books[idx].chapters) return `${books[idx].name} ${chapter + 1}`;
    return idx + 1 < books.length ? `${books[idx + 1].name} 1` : null;
  };

  // Called by both the narrator and text-to-speech when the chapter ends.
  const onChapterFinished = () => {
    stopAllAudio();
    if (autoContinueRef.current) {
      if (stepChapterRef.current(1)) resumeAfterLoad.current = true;
      return;
    }
    setChapterDone(true);
  };

  const continueToNextChapter = () => {
    setChapterDone(false);
    if (stepChapterRef.current(1)) resumeAfterLoad.current = true;
  };

  const onChapterFinishedRef = useRef(onChapterFinished);
  useEffect(() => { onChapterFinishedRef.current = onChapterFinished; });

  const toggleAutoContinue = () => {
    const next = !autoContinue;
    setAutoContinue(next);
    try { localStorage.setItem(AUTO_CONTINUE_KEY, next ? '1' : '0'); } catch {}
  };

  // ---------- translation / audio mode ----------
  const changeTranslation = (t: Translation) => {
    if (t === translation) return;
    stopAllAudio();
    setTranslation(t);
    // narrator audio is KJV-only: keep what you hear matching what you read
    if (t !== 'KJV') setMode('tts');
    try { localStorage.setItem(TRANSLATION_KEY, t); } catch {}
  };

  const chooseMode = (m: AudioMode) => {
    if (m === 'myvoice' && !voiceStatus?.has_voice) {
      setVoiceStudioOpen(true);
      return;
    }
    stopAllAudio();
    setMode(m);
    if (m === 'narrator' && translation !== 'KJV') {
      changeTranslation('KJV');
      showToast('The narrator reads the KJV, so the text switched to KJV to match.');
    }
  };

  // ---------- playback ----------
  const stopAllAudio = () => {
    synth.current?.cancel();
    const el = audioRef.current;
    if (el) { el.pause(); el.removeAttribute('src'); el.load(); }
    setIsPlaying(false);
    setCurrentVerseIndex(0);
    setAudioTime(0);
    setAudioDuration(0);
    resumeAfterLoad.current = false;
  };

  const speakVerseAt = (i: number) => {
    const list = versesRef.current;
    if (!synth.current || list.length === 0) return;
    const verse = list[i];
    if (!verse) return;
    utteranceRef.current = new SpeechSynthesisUtterance(cleanVerseText(verse.text));
    utteranceRef.current.rate = rateRef.current;
    if (voiceRef.current) utteranceRef.current.voice = voiceRef.current;
    utteranceRef.current.onend = () => {
      if (i < list.length - 1) {
        setCurrentVerseIndex(i + 1);
      } else {
        onChapterFinishedRef.current();
      }
    };
    synth.current.speak(utteranceRef.current);
    setIsPlaying(true);
  };

  const playMyVoice = async () => {
    if (!selectedBookId || chapter === null) return;
    const el = audioRef.current;
    if (!el) return;
    setVoicePreparing(true);
    try {
      const res: { url: string } = await api.post('/api/voice/chapter', { translation, book_id: selectedBookId, chapter });
      el.src = res.url.startsWith('/') ? `${API_URL}${res.url}` : res.url;
      el.playbackRate = rateRef.current;
      await el.play();
      setIsPlaying(true);
      api.get('/api/voice/status').then(setVoiceStatus).catch(() => {});
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not play this chapter in your voice.');
    } finally {
      setVoicePreparing(false);
    }
  };

  const startPlayback = () => {
    if (versesRef.current.length === 0) return;
    if (mode === 'myvoice') {
      playMyVoice();
      return;
    }
    if (mode === 'narrator' && selectedBookId && chapter !== null) {
      const el = audioRef.current;
      if (!el) return;
      el.src = narratorUrl(selectedBookId, chapter);
      el.playbackRate = rateRef.current;
      el.play().then(() => setIsPlaying(true)).catch(() => {
        setMode('tts');
        speakVerseAt(0);
      });
    } else {
      speakVerseAt(currentVerseIndex);
    }
  };

  const handlePlayPause = () => {
    setChapterDone(false);
    if (isPlaying) {
      if (mode !== 'tts') audioRef.current?.pause();
      else synth.current?.pause();
      setIsPlaying(false);
      return;
    }
    if (mode === 'tts' && synth.current?.paused) {
      synth.current.resume();
      setIsPlaying(true);
      return;
    }
    if (mode !== 'tts' && audioRef.current?.getAttribute('src')) {
      audioRef.current.play();
      setIsPlaying(true);
      return;
    }
    startPlayback();
  };

  const handleStop = () => stopAllAudio();

  // TTS: continue to next verse whenever the index advances while playing
  useEffect(() => {
    if (mode !== 'tts' || !isPlaying || verses.length === 0) return;
    if (currentVerseIndex === 0) return;
    speakVerseAt(currentVerseIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentVerseIndex]);

  const handleRateChange = (rate: number) => {
    setSpeechRate(rate);
    if (audioRef.current) audioRef.current.playbackRate = rate;
    if (utteranceRef.current) utteranceRef.current.rate = rate;
  };

  const handleSeek = (t: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = t;
      setAudioTime(t);
    }
  };

  // ---------- sleep timer ----------
  const setSleep = (min: number | null) => {
    setSleepMin(min);
    if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
    if (min) {
      sleepTimerRef.current = setTimeout(() => {
        stopAllAudio();
        setSleepMin(null);
        showToast('Sleep timer: playback stopped. God bless your rest.');
      }, min * 60 * 1000);
    }
  };

  // ---------- Media Session (lock-screen controls) ----------
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !selectedBook || chapter === null) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: `${selectedBook.name} ${chapter}`,
      artist: `CHRIST-LIKE Bible (${translation}, ${mode === 'narrator' ? 'narrator' : mode === 'myvoice' ? 'my voice' : 'Text-to-Speech'})`,
    });
    navigator.mediaSession.setActionHandler('play', () => startPlayback());
    navigator.mediaSession.setActionHandler('pause', () => handlePlayPause());
    navigator.mediaSession.setActionHandler('previoustrack', () => stepChapterRef.current(-1));
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      resumeAfterLoad.current = isPlaying;
      stepChapterRef.current(1);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBookId, chapter, mode, isPlaying, translation]);

  // ---------- highlight selection ----------
  const highlightForVerse = (num: number): Highlight | undefined =>
    highlights.find((h) => num >= h.verse_start && num <= h.verse_end);

  const tapVerse = (num: number) => {
    if (!getToken()) {
      showToast('Sign in to highlight Scripture.');
      return;
    }
    const existing = highlightForVerse(num);
    if (selStart !== null) {
      // extending the current selection
      if (num < selStart) { setSelStart(num); }
      else { setSelEnd(num); }
      return;
    }
    if (existing) {
      setSelStart(existing.verse_start);
      setSelEnd(existing.verse_end);
      setEditTargetId(existing.id);
      setNoteText(existing.note || '');
    } else {
      setSelStart(num);
      setSelEnd(num);
      setEditTargetId(null);
      setNoteText('');
    }
    setNoteOpen(false);
  };

  const clearSelection = () => {
    setSelStart(null);
    setSelEnd(null);
    setEditTargetId(null);
    setNoteOpen(false);
  };

  const refreshHighlights = async () => {
    if (!selectedBookId || chapter === null) return;
    const res = await fetch(`${API_URL}/api/bible/highlights?book=${selectedBookId}&chapter=${chapter}&translation=${translation}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (res.ok) {
      const rows: Highlight[] = await res.json();
      setHighlights(rows);
      try { localStorage.setItem(hlCacheKey, JSON.stringify(rows)); } catch {}
    }
  };

  const applyColor = async (color: string) => {
    if (selStart === null || selEnd === null || !selectedBookId || chapter === null) return;
    const headers = {
      Authorization: `Bearer ${getToken()}`,
      'Content-Type': 'application/json',
    };
    try {
      if (editTargetId) {
        const res = await fetch(`${API_URL}/api/bible/highlights/${editTargetId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ color, verse_start: selStart, verse_end: selEnd }),
        });
        if (!res.ok) throw new Error((await res.json()).detail);
      } else {
        const res = await fetch(`${API_URL}/api/bible/highlights`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            translation,
            book_id: selectedBookId,
            chapter,
            verse_start: selStart,
            verse_end: selEnd,
            color,
            note: noteText.trim() || undefined,
          }),
        });
        if (!res.ok) throw new Error((await res.json()).detail);
      }
      await refreshHighlights();
      clearSelection();
    } catch (err: any) {
      showToast(err.message || 'Could not save highlight.');
    }
  };

  const saveNote = async () => {
    if (!editTargetId) return;
    try {
      const res = await fetch(`${API_URL}/api/bible/highlights/${editTargetId}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: noteText.trim() }),
      });
      if (!res.ok) throw new Error((await res.json()).detail);
      await refreshHighlights();
      setNoteOpen(false);
      showToast('Note saved.');
    } catch (err: any) {
      showToast(err.message || 'Could not save note.');
    }
  };

  const removeHighlight = async () => {
    if (!editTargetId) return;
    try {
      const res = await fetch(`${API_URL}/api/bible/highlights/${editTargetId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error((await res.json()).detail);
      await refreshHighlights();
      clearSelection();
    } catch (err: any) {
      showToast(err.message || 'Could not remove highlight.');
    }
  };

  const inSelection = (num: number) =>
    selStart !== null && selEnd !== null && num >= selStart && num <= selEnd;

  const fmt = (n: number) => {
    if (!Number.isFinite(n)) return '0:00';
    const m = Math.floor(n / 60);
    const s = Math.floor(n % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="flex bg-parchment min-h-screen">
      <Sidebar />
      <div className="flex-1 ml-0 md:ml-64 pt-24 md:pt-12 px-4 sm:px-8 pb-24 max-w-4xl mx-auto w-full">
        <header className="mb-8">
          <p className="text-[13px] font-medium text-gold-deep/90 mb-1">Scripture</p>
          <h1 className="font-display text-3xl md:text-[2.1rem] text-ink leading-[1.15] tracking-[-0.01em]">Read the Bible</h1>
          <p className="text-ink/50 mt-2 text-sm md:text-base max-w-xl">
            Your pocket Bible — tap verses to highlight, listen to keep reading.
          </p>
        </header>

        {planCtx && (() => {
          const idx = planCtx.readings.findIndex((r) => r.book_id === selectedBookId && r.chapter === chapter);
          const nextReading = idx >= 0 ? planCtx.readings[idx + 1] : planCtx.readings[0];
          const markDone = async () => {
            setPlanSaving(true);
            try {
              await api.post(`/api/plans/${planCtx.planId}/days/${planCtx.day}`, { done: true });
              setPlanCtx({ ...planCtx, done: true });
              showToast(`Day ${planCtx.day} done. Well done!`);
            } catch (err) {
              showToast(err instanceof Error ? err.message : 'Could not save.');
            } finally {
              setPlanSaving(false);
            }
          };
          return (
            <div className="mb-4 rounded-xl border border-gold/30 bg-gold/[0.07] p-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <Link href={`/plans/${planCtx.planId}`} className="text-xs font-semibold text-gold-deep hover:underline">
                    {planCtx.title} · Day {planCtx.day}
                  </Link>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {planCtx.readings.map((r) => {
                      const current = r.book_id === selectedBookId && r.chapter === chapter;
                      return (
                        <button
                          key={`${r.book_id}${r.chapter}`}
                          onClick={() => { setSelectedBookId(r.book_id); setChapter(r.chapter); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                          className={`px-3 py-1 rounded-full text-xs font-medium border transition ${current ? 'bg-ink text-cream border-ink' : 'bg-white border-ink/15 text-ink/70 hover:border-ink/40'}`}
                        >
                          {r.book_name} {r.chapter}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  {nextReading && (
                    <button onClick={() => { setSelectedBookId(nextReading.book_id); setChapter(nextReading.chapter); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                      className="px-3.5 py-2 rounded-lg border border-ink/15 bg-white text-sm font-medium text-ink hover:border-ink/40">
                      {idx >= 0 ? 'Next' : 'Go to'}: {nextReading.book_name} {nextReading.chapter} →
                    </button>
                  )}
                  {planCtx.done ? (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-50 text-emerald-700 text-sm font-medium"><Check className="w-4 h-4" /> Day done</span>
                  ) : (
                    <button onClick={markDone} disabled={planSaving} className="px-3.5 py-2 rounded-lg bg-gold text-night text-sm font-semibold hover:bg-gold/90 disabled:opacity-60">
                      {planSaving ? 'Saving…' : `Mark day ${planCtx.day} done`}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Book selector bar */}
        <div className="bg-white p-4 rounded-xl border border-ink/10 mb-4 relative">
          <button
            onClick={() => setShowBookPicker((s) => !s)}
            className="flex items-center gap-2 text-ink font-medium"
          >
            <BookOpen className="w-5 h-5 text-gold" strokeWidth={1.5} />
            {selectedBook ? selectedBook.name : 'Choose a book'}
            <ChevronDown className={`w-4 h-4 text-ink/40 transition-transform ${showBookPicker ? 'rotate-180' : ''}`} />
          </button>
          <div className="absolute top-3 right-4 inline-flex rounded-full bg-ink/5 p-1" role="group" aria-label="Translation">
            {TRANSLATIONS.map((t) => (
              <button
                key={t.id}
                onClick={() => changeTranslation(t.id)}
                aria-pressed={translation === t.id}
                className={`px-3 py-1 rounded-full text-xs font-medium transition ${
                  translation === t.id ? 'bg-ink text-cream' : 'text-ink/60 hover:text-ink'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {showBookPicker && (
            <div className="mt-4 pt-4 border-t border-ink/10 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 max-h-72 overflow-y-auto">
              {books.map((book) => (
                <button
                  key={book.bookid}
                  onClick={() => pickBook(book.bookid)}
                  className={`px-3 py-2 rounded-lg text-sm text-left transition ${
                    book.bookid === selectedBookId
                      ? 'bg-gold/15 text-ink font-medium'
                      : 'text-ink/70 hover:bg-ink/5'
                  }`}
                >
                  {book.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Chapter picker */}
        {selectedBook && (
          <div className="bg-white p-4 rounded-xl border border-ink/10 mb-8">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-ink/70">
                {selectedBook.name} — {chapter ? `Chapter ${chapter}` : 'choose a chapter'}
              </span>
              <div className="flex items-center gap-3">
                {chapter !== null && (
                  <>
                    <button onClick={() => stepChapter(-1)} className="p-1.5 rounded-lg hover:bg-ink/5" aria-label="Previous chapter">
                      <SkipBack className="w-4 h-4 text-ink/60" />
                    </button>
                    <button onClick={() => stepChapter(1)} className="p-1.5 rounded-lg hover:bg-ink/5" aria-label="Next chapter">
                      <SkipForward className="w-4 h-4 text-ink/60" />
                    </button>
                    <button
                      onClick={() => setChapter(null)}
                      className="text-xs text-gold font-medium hover:underline"
                    >
                      Change chapter
                    </button>
                  </>
                )}
              </div>
            </div>

            {chapter === null && (
              <div className="grid grid-cols-5 sm:grid-cols-6 md:grid-cols-10 gap-2">
                {Array.from({ length: selectedBook.chapters }, (_, i) => i + 1).map((num) => (
                  <button
                    key={num}
                    onClick={() => pickChapter(num)}
                    className="aspect-square rounded-lg text-sm font-medium text-ink/70 bg-cream hover:bg-gold/15 hover:text-ink transition"
                  >
                    {num}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Audio Player Controls */}
        {verses.length > 0 && (
          <div className="bg-cream p-4 rounded-xl border border-ink/[0.06] mb-6">
            {/* mode toggle */}
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <div className="inline-flex flex-wrap rounded-full bg-ink/5 p-1">
                <button
                  onClick={() => chooseMode('narrator')}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition ${
                    mode === 'narrator' ? 'bg-ink text-cream' : 'text-ink/60'
                  }`}
                >
                  <Headphones className="w-3.5 h-3.5" /> Narrator (KJV)
                </button>
                <button
                  onClick={() => chooseMode('tts')}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition ${
                    mode === 'tts' ? 'bg-ink text-cream' : 'text-ink/60'
                  }`}
                >
                  <Volume2 className="w-3.5 h-3.5" /> Speech ({translation})
                </button>
                {voiceStatus?.enabled && (voiceStatus.has_voice || voiceStatus.allowed) && (
                  <button
                    onClick={() => chooseMode('myvoice')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition ${
                      mode === 'myvoice' ? 'bg-ink text-cream' : 'text-ink/60'
                    }`}
                  >
                    <AudioLines className="w-3.5 h-3.5" /> {voiceStatus.has_voice ? 'My voice' : 'Use my voice'}
                  </button>
                )}
              </div>
              {sleepMin !== null && (
                <span className="ml-auto inline-flex items-center gap-1 text-xs text-gold font-medium">
                  <Moon className="w-3.5 h-3.5" /> {sleepMin} min
                </span>
              )}
              <button
                onClick={() => setShowSettings((s) => !s)}
                className={`${sleepMin === null ? 'ml-auto' : ''} p-2 rounded-lg hover:bg-ink/5 transition`}
                aria-label="Playback settings"
              >
                <Settings2 className="w-5 h-5 text-ink" />
              </button>
            </div>

            <div className="flex items-center gap-3 md:gap-4 flex-wrap">
              <button
                onClick={handlePlayPause}
                className="w-12 h-12 rounded-full bg-gold flex items-center justify-center hover:bg-gold/90 transition flex-shrink-0"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="w-5 h-5 text-night" fill="currentColor" />
                ) : (
                  <Play className="w-5 h-5 text-night ml-1" fill="currentColor" />
                )}
              </button>
              <button
                onClick={handleStop}
                className="w-10 h-10 rounded-full bg-ink/10 flex items-center justify-center hover:bg-ink/20 transition flex-shrink-0"
                aria-label="Stop"
              >
                <Square className="w-4 h-4 text-ink" fill="currentColor" />
              </button>
              <button
                onClick={() => stepChapter(-1)}
                className="w-10 h-10 rounded-full bg-ink/10 flex items-center justify-center hover:bg-ink/20 transition flex-shrink-0"
                aria-label="Previous chapter"
              >
                <SkipBack className="w-4 h-4 text-ink" />
              </button>
              <button
                onClick={() => stepChapter(1)}
                className="w-10 h-10 rounded-full bg-ink/10 flex items-center justify-center hover:bg-ink/20 transition flex-shrink-0"
                aria-label="Next chapter"
              >
                <SkipForward className="w-4 h-4 text-ink" />
              </button>

              {mode !== 'tts' ? (
                <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                  <span className="text-xs text-ink/50 tabular-nums w-10">{fmt(audioTime)}</span>
                  <input
                    type="range"
                    min={0}
                    max={audioDuration || 1}
                    value={audioTime}
                    onChange={(e) => handleSeek(Number(e.target.value))}
                    className="flex-1 h-1 accent-gold"
                    aria-label="Seek"
                  />
                  <span className="text-xs text-ink/50 tabular-nums w-10">{fmt(audioDuration)}</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs md:text-sm text-ink/60">
                  <Volume2 className="w-4 h-4" />
                  <span>Verse {currentVerseIndex + 1} of {verses.length}</span>
                </div>
              )}
            </div>

            {voicePreparing && (
              <div className="mt-4 flex items-center gap-3 rounded-xl bg-white border border-ink/10 px-4 py-3 text-sm text-ink/70" role="status">
                <span className="w-4 h-4 border-2 border-ink/20 border-t-gold rounded-full animate-spin" />
                Preparing {selectedBook?.name} {chapter} in your voice… the first play of a chapter can take up to a minute.
              </div>
            )}

            {chapterDone && (
              <div className="mt-4 rounded-xl bg-white border border-gold/30 p-4 flex flex-col sm:flex-row sm:items-center gap-3" role="status">
                <p className="text-sm text-ink flex-1">
                  You finished <span className="font-medium">{selectedBook?.name} {chapter}</span>.
                  {nextChapterLabel() ? <> Continue to <span className="font-medium">{nextChapterLabel()}</span>?</> : ' You have reached the end of the Bible.'}
                </p>
                <div className="flex gap-2">
                  {nextChapterLabel() && (
                    <button onClick={continueToNextChapter} className="px-4 py-2 rounded-lg bg-gold text-night text-sm font-semibold hover:bg-gold/90 transition">
                      Continue
                    </button>
                  )}
                  <button onClick={() => setChapterDone(false)} className="px-4 py-2 rounded-lg bg-ink/10 text-ink text-sm font-medium hover:bg-ink/20 transition">
                    Stop here
                  </button>
                </div>
              </div>
            )}

            {showSettings && (
              <div className="mt-4 pt-4 border-t border-ink/10 space-y-4">
                <div>
                  <label className="text-xs font-medium text-ink/70 mb-2 block">
                    Playback Speed: {speechRate}x
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                      <button
                        key={rate}
                        onClick={() => handleRateChange(rate)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                          speechRate === rate
                            ? 'bg-gold text-night'
                            : 'bg-ink/10 text-ink/70 hover:bg-ink/20'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-ink/70 mb-2 block">Sleep timer</label>
                  <div className="flex flex-wrap gap-2">
                    {[5, 10, 15, 30, 45, 60].map((min) => (
                      <button
                        key={min}
                        onClick={() => setSleep(sleepMin === min ? null : min)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                          sleepMin === min
                            ? 'bg-ink text-cream'
                            : 'bg-ink/10 text-ink/70 hover:bg-ink/20'
                        }`}
                      >
                        {min} min
                      </button>
                    ))}
                    {sleepMin !== null && (
                      <button onClick={() => setSleep(null)} className="px-3 py-1.5 rounded-lg text-xs font-medium text-red-500 hover:bg-red-50">
                        Off
                      </button>
                    )}
                  </div>
                </div>

                {mode === 'myvoice' && voiceStatus?.voice && (
                  <div className="flex items-center justify-between gap-4">
                    <span>
                      <span className="text-xs font-medium text-ink/70 block">Reading voice: {voiceStatus.voice.name}</span>
                      <span className="text-xs text-ink/45">{voiceStatus.chapters_last_24h} of {voiceStatus.daily_limit} new chapters in the last 24 hours</span>
                    </span>
                    <button onClick={() => setVoiceStudioOpen(true)} className="text-xs font-medium text-gold-deep hover:underline">Manage</button>
                  </div>
                )}

                <label className="flex items-center justify-between gap-4 cursor-pointer">
                  <span>
                    <span className="text-xs font-medium text-ink/70 block">Continue to the next chapter automatically</span>
                    <span className="text-xs text-ink/45">Off: listening stops at the end of the chapter you chose and asks first.</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoContinue}
                    onClick={toggleAutoContinue}
                    className={`relative w-10 h-6 rounded-full transition flex-shrink-0 ${autoContinue ? 'bg-gold' : 'bg-ink/15'}`}
                  >
                    <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-all ${autoContinue ? 'left-5' : 'left-1'}`} />
                  </button>
                </label>

                {mode === 'tts' && (
                  <div>
                    <label className="text-xs font-medium text-ink/70 mb-2 block">Voice</label>
                    <select
                      value={selectedVoice?.name || ''}
                      onChange={(e) => {
                        const voice = voices.find((v) => v.name === e.target.value);
                        setSelectedVoice(voice || null);
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-ink/15 text-sm"
                    >
                      {voices.map((voice) => (
                        <option key={voice.name} value={voice.name}>
                          {voice.name} — {voice.lang}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Reading Area */}
        <div className="bg-white p-5 md:p-12 rounded-xl border border-ink/10 min-h-[60vh] relative">
          {loading ? (
            <div className="flex items-center justify-center h-64">
              <div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
            </div>
          ) : error ? (
            <p className="text-center text-ink/50">{error}</p>
          ) : verses.length > 0 ? (
            <div>
              <h2 className="font-display text-lg md:text-xl text-ink mb-6 border-b border-ink/10 pb-4">
                {selectedBook?.name} {chapter}
                <span className="ml-2 text-xs font-sans font-medium text-ink/40 align-middle">{translation}</span>
                {selStart !== null && (
                  <span className="ml-3 text-xs font-sans font-medium text-gold align-middle">
                    highlighting — tap another verse to extend
                  </span>
                )}
              </h2>
              <div className="space-y-3">
                {verses.map((verse, index) => {
                  const hl = highlightForVerse(verse.verse);
                  const isTTSActive = mode === 'tts' && index === currentVerseIndex && isPlaying;
                  return (
                    <p
                      id={`v-${verse.verse}`}
                      key={verse.pk}
                      onClick={() => tapVerse(verse.verse)}
                      className={`font-serif text-base md:text-lg leading-relaxed rounded-md px-1.5 py-1 cursor-pointer transition-colors ${
                        isTTSActive || inSelection(verse.verse)
                          ? 'ring-2 ring-gold/70'
                          : ''
                      }`}
                      style={hl ? { backgroundColor: MARKER[hl.color] || MARKER.yellow } : undefined}
                    >
                      <span className="text-gold font-sans text-sm font-bold mr-2 align-super">
                        {verse.verse}
                        {hl && hl.note ? <StickyNote className="inline-block w-3 h-3 ml-1 text-ink/40" /> : null}
                      </span>
                      {cleanVerseText(verse.text)}
                    </p>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-center text-ink/50">
              {selectedBook ? 'Choose a chapter above to begin reading.' : 'Choose a book to begin reading.'}
            </p>
          )}

          {/* Highlight toolbar */}
          {selStart !== null && verses.length > 0 && (
            <div className="sticky bottom-2 mt-6 mx-auto w-fit max-w-full bg-ink text-cream rounded-2xl shadow-xl px-4 py-3 space-y-2.5 z-30">
              <div className="flex items-center justify-center gap-2.5">
                {Object.entries(MARKER).map(([key, color]) => (
                  <button
                    key={key}
                    onClick={() => applyColor(key)}
                    className="w-7 h-7 rounded-full border-2 border-white/30 hover:scale-110 transition"
                    style={{ backgroundColor: color }}
                    aria-label={`Highlight ${key}`}
                    title={key}
                  />
                ))}
              </div>
              <div className="flex items-center justify-center gap-2 text-xs">
                <span className="text-cream/60">
                  vv. {selStart}{selEnd !== selStart ? `–${selEnd}` : ''}
                </span>
                {editTargetId && (
                  <>
                    <button
                      onClick={() => setNoteOpen((v) => !v)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-cream/10 hover:bg-cream/20"
                    >
                      <StickyNote className="w-3.5 h-3.5" /> Note
                    </button>
                    <button
                      onClick={removeHighlight}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-500/20 text-red-200 hover:bg-red-500/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  </>
                )}
                <button
                  onClick={clearSelection}
                  className="px-2.5 py-1 rounded-full hover:bg-cream/10 text-cream/70"
                >
                  Cancel
                </button>
              </div>
              {noteOpen && (
                <div className="flex items-center gap-2">
                  <input
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Add a note…"
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-cream/10 text-sm placeholder:text-cream/40 outline-none focus:ring-1 focus:ring-gold"
                  />
                  <button onClick={saveNote} className="px-3 py-1.5 rounded-lg bg-gold text-night text-xs font-semibold">
                    Save
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Fellowship notes drawn from this chapter, linked to the rest of Scripture */}
        {selectedBook && chapter !== null && verses.length > 0 && !loading && (
          <ChapterNotes
            key={`${translation}-${selectedBook.bookid}-${chapter}`}
            translation={translation}
            bookId={selectedBook.bookid}
            bookName={selectedBook.name}
            chapter={chapter}
            books={books}
            onJumpToVerse={jumpToVerse}
            onOpenPassage={openPassage}
          />
        )}

        {returnTo && (
          <button
            onClick={() => {
              const back = returnTo;
              setReturnTo(null);
              if (back.book === selectedBookId && back.chapter === chapter) { window.scrollTo({ top: back.scrollY, behavior: 'smooth' }); return; }
              pendingScrollY.current = back.scrollY;
              setSelectedBookId(back.book);
              setChapter(back.chapter);
              try { window.history.pushState(null, '', `/bible?book=${back.book}&chapter=${back.chapter}`); } catch { /* ignore */ }
            }}
            className="fixed z-40 left-1/2 -translate-x-1/2 md:left-[calc(50%+8rem)] bottom-24 md:bottom-8 flex items-center gap-2 pl-3 pr-4 py-2.5 rounded-full bg-ink text-cream text-sm font-medium shadow-xl max-w-[90vw]"
          >
            <span aria-hidden>←</span> <span className="truncate">Back to {returnTo.label} notes</span>
          </button>
        )}

        {/* narrator element (kept mounted for the whole session) */}
        <audio
          ref={audioRef}
          preload="auto"
          className="hidden"
          onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setAudioDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => onChapterFinishedRef.current()}
          onError={() => {
            // removeAttribute('src') also fires error — ignore that case
            if (!audioRef.current?.getAttribute('src')) return;
            setIsPlaying(false);
            if (mode === 'myvoice') {
              showToast('Could not play your voice recording for this chapter. Please try again.');
              return;
            }
            // No narrator file for this book/chapter — fall back to TTS.
            setMode('tts');
            showToast('Narrator audio unavailable for this chapter — switched to Text-to-Speech.');
          }}
        />

        {voiceStudioOpen && voiceStatus && (
          <VoiceStudio
            open
            status={voiceStatus}
            onClose={() => setVoiceStudioOpen(false)}
            onChanged={(s) => {
              setVoiceStatus(s);
              if (s.has_voice) { stopAllAudio(); setMode('myvoice'); }
              else if (mode === 'myvoice') { stopAllAudio(); setMode('tts'); }
            }}
          />
        )}

        {toast && (
          <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 bg-ink text-cream text-sm px-4 py-2.5 rounded-xl shadow-lg max-w-[90vw]">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}
