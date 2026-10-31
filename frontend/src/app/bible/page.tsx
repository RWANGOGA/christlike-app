'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import Sidebar from '@/components/Sidebar';
import {
  BookOpen, Play, Pause, Square, Volume2, Settings2, ChevronDown,
  StickyNote, Trash2, Moon, SkipBack, SkipForward, Headphones,
} from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8002';
const TRANSLATION = 'BSB';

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

// Public-domain KJV chapter recordings (Speaking Bible). Book ids match the
// USFX ids helloao uses (GEN, JHN, 1CO...). Falls back to TTS on a 404.
function narratorUrl(bookId: string, chapter: number): string {
  const b = bookId.toUpperCase();
  return `https://static.speakingbible.com/audio/b567d32458d0dbad0cd16493f0145c54/kjv/${b}/${b}_${String(chapter).padStart(3, '0')}.MP3`;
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

  // ---- highlighting ----
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [selStart, setSelStart] = useState<number | null>(null);
  const [selEnd, setSelEnd] = useState<number | null>(null);
  const [editTargetId, setEditTargetId] = useState<number | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');

  // ---- audio (shared) ----
  const [mode, setMode] = useState<'narrator' | 'tts'>('narrator');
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
  useEffect(() => { versesRef.current = verses; }, [verses]);
  useEffect(() => { voiceRef.current = selectedVoice; }, [selectedVoice]);
  useEffect(() => { rateRef.current = speechRate; }, [speechRate]);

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
    const b = params.get('book');
    const c = params.get('chapter');
    if (!b || !c) return;
    const ch = Number(c);
    if (!Number.isInteger(ch) || ch < 1) return;
    jumpVerseRef.current = Number(params.get('verse')) || null;
    setSelectedBookId(b.toUpperCase());
    setChapter(ch);
  }, []);

  // 1. Fetch the list of books on mount
  useEffect(() => {
    const fetchBooks = async () => {
      try {
        const res = await fetch(`${API_URL}/api/bible/books`);
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) setBooks(data);
      } catch (err) {
        console.error('Failed to fetch books', err);
      }
    };
    fetchBooks();
  }, []);

  // 2. Fetch verses whenever book + chapter are both chosen
  useEffect(() => {
    if (selectedBookId === null || chapter === null) return;

    const fetchChapter = async () => {
      setLoading(true);
      setError('');
      setVerses([]);
      setSelStart(null);
      setSelEnd(null);
      setEditTargetId(null);
      // capture before stopAllAudio() resets it
      const shouldResume = resumeAfterLoad.current;
      resumeAfterLoad.current = false;
      stopAllAudio();
      try {
        const res = await fetch(`${API_URL}/api/bible/chapter/${selectedBookId}/${chapter}`);
        if (!res.ok) throw new Error('Chapter not found');
        const data = await res.json();
        if (Array.isArray(data)) {
          setVerses(data);
          if (jumpVerseRef.current) {
            const target = jumpVerseRef.current;
            jumpVerseRef.current = null;
            setTimeout(() => {
              document.getElementById(`v-${target}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 150);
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
  }, [selectedBookId, chapter]);

  // 3. Load this chapter's highlights (cache-first for instant paint)
  const hlCacheKey = `hl:${TRANSLATION}:${selectedBookId}:${chapter}`;
  useEffect(() => {
    if (!selectedBookId || chapter === null || !getToken()) {
      setHighlights([]);
      return;
    }
    try {
      const cached = localStorage.getItem(hlCacheKey);
      if (cached) setHighlights(JSON.parse(cached));
    } catch {}
    fetch(`${API_URL}/api/bible/highlights?book=${selectedBookId}&chapter=${chapter}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Highlight[]) => {
        setHighlights(rows);
        try { localStorage.setItem(hlCacheKey, JSON.stringify(rows)); } catch {}
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBookId, chapter]);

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
      } else if (sleepMin === null) {
        // chapter finished while listening: keep going in the next chapter
        if (stepChapter(1)) resumeAfterLoad.current = true;
      } else {
        setIsPlaying(false);
      }
    };
    synth.current.speak(utteranceRef.current);
    setIsPlaying(true);
  };

  const startPlayback = () => {
    if (versesRef.current.length === 0) return;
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
    if (isPlaying) {
      if (mode === 'narrator') audioRef.current?.pause();
      else synth.current?.pause();
      setIsPlaying(false);
      return;
    }
    if (mode === 'tts' && synth.current?.paused) {
      synth.current.resume();
      setIsPlaying(true);
      return;
    }
    if (mode === 'narrator' && audioRef.current?.src) {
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
      artist: `CHRIST-LIKE Bible (${mode === 'narrator' ? 'KJV audio' : 'Text-to-Speech'})`,
    });
    navigator.mediaSession.setActionHandler('play', () => startPlayback());
    navigator.mediaSession.setActionHandler('pause', () => handlePlayPause());
    navigator.mediaSession.setActionHandler('previoustrack', () => stepChapter(-1));
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      resumeAfterLoad.current = isPlaying;
      stepChapter(1);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBookId, chapter, mode, isPlaying]);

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
    const res = await fetch(`${API_URL}/api/bible/highlights?book=${selectedBookId}&chapter=${chapter}`, {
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
          method: 'PATCH', headers, body: JSON.stringify({ color }),
        });
        if (!res.ok) throw new Error((await res.json()).detail);
      } else {
        const res = await fetch(`${API_URL}/api/bible/highlights`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            translation: TRANSLATION,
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
    <div className="flex bg-[#FBF7EE] min-h-screen">
      <Sidebar />
      <div className="flex-1 ml-0 md:ml-64 pt-20 md:pt-8 px-4 md:px-8 pb-8 max-w-4xl mx-auto w-full">
        <header className="mb-8">
          <h1 className="font-[family-name:var(--font-display)] text-xl md:text-2xl text-[#23213A]">
            Read the Bible
          </h1>
          <p className="text-[#23213A]/50 mt-1 text-sm md:text-base">
            Your pocket Bible — tap verses to highlight, listen to keep reading.
          </p>
        </header>

        {/* Book selector bar */}
        <div className="bg-white p-4 rounded-xl border border-[#23213A]/10 mb-4 relative">
          <button
            onClick={() => setShowBookPicker((s) => !s)}
            className="flex items-center gap-2 text-[#23213A] font-medium"
          >
            <BookOpen className="w-5 h-5 text-[#E3A857]" strokeWidth={1.5} />
            {selectedBook ? selectedBook.name : 'Choose a book'}
            <ChevronDown className={`w-4 h-4 text-[#23213A]/40 transition-transform ${showBookPicker ? 'rotate-180' : ''}`} />
          </button>

          {showBookPicker && (
            <div className="mt-4 pt-4 border-t border-[#23213A]/10 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 max-h-72 overflow-y-auto">
              {books.map((book) => (
                <button
                  key={book.bookid}
                  onClick={() => pickBook(book.bookid)}
                  className={`px-3 py-2 rounded-lg text-sm text-left transition ${
                    book.bookid === selectedBookId
                      ? 'bg-[#E3A857]/15 text-[#23213A] font-medium'
                      : 'text-[#23213A]/70 hover:bg-[#23213A]/5'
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
          <div className="bg-white p-4 rounded-xl border border-[#23213A]/10 mb-8">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-[#23213A]/70">
                {selectedBook.name} — {chapter ? `Chapter ${chapter}` : 'choose a chapter'}
              </span>
              <div className="flex items-center gap-3">
                {chapter !== null && (
                  <>
                    <button onClick={() => stepChapter(-1)} className="p-1.5 rounded-lg hover:bg-[#23213A]/5" aria-label="Previous chapter">
                      <SkipBack className="w-4 h-4 text-[#23213A]/60" />
                    </button>
                    <button onClick={() => stepChapter(1)} className="p-1.5 rounded-lg hover:bg-[#23213A]/5" aria-label="Next chapter">
                      <SkipForward className="w-4 h-4 text-[#23213A]/60" />
                    </button>
                    <button
                      onClick={() => setChapter(null)}
                      className="text-xs text-[#E3A857] font-medium hover:underline"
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
                    className="aspect-square rounded-lg text-sm font-medium text-[#23213A]/70 bg-[#FBF7EE] hover:bg-[#E3A857]/15 hover:text-[#23213A] transition"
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
          <div className="bg-white p-4 rounded-xl border border-[#23213A]/10 mb-6 shadow-sm">
            {/* mode toggle */}
            <div className="flex items-center gap-2 mb-4">
              <div className="inline-flex rounded-full bg-[#23213A]/5 p-1">
                <button
                  onClick={() => { stopAllAudio(); setMode('narrator'); }}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition ${
                    mode === 'narrator' ? 'bg-[#23213A] text-[#FBF7EE]' : 'text-[#23213A]/60'
                  }`}
                >
                  <Headphones className="w-3.5 h-3.5" /> Narrator (KJV)
                </button>
                <button
                  onClick={() => { stopAllAudio(); setMode('tts'); }}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition ${
                    mode === 'tts' ? 'bg-[#23213A] text-[#FBF7EE]' : 'text-[#23213A]/60'
                  }`}
                >
                  <Volume2 className="w-3.5 h-3.5" /> Speech (BSB)
                </button>
              </div>
              {sleepMin !== null && (
                <span className="ml-auto inline-flex items-center gap-1 text-xs text-[#E3A857] font-medium">
                  <Moon className="w-3.5 h-3.5" /> {sleepMin} min
                </span>
              )}
              <button
                onClick={() => setShowSettings((s) => !s)}
                className={`${sleepMin === null ? 'ml-auto' : ''} p-2 rounded-lg hover:bg-[#23213A]/5 transition`}
                aria-label="Playback settings"
              >
                <Settings2 className="w-5 h-5 text-[#23213A]" />
              </button>
            </div>

            <div className="flex items-center gap-3 md:gap-4 flex-wrap">
              <button
                onClick={handlePlayPause}
                className="w-12 h-12 rounded-full bg-[#E3A857] flex items-center justify-center hover:bg-[#E3A857]/90 transition flex-shrink-0"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="w-5 h-5 text-[#171B33]" fill="currentColor" />
                ) : (
                  <Play className="w-5 h-5 text-[#171B33] ml-1" fill="currentColor" />
                )}
              </button>
              <button
                onClick={handleStop}
                className="w-10 h-10 rounded-full bg-[#23213A]/10 flex items-center justify-center hover:bg-[#23213A]/20 transition flex-shrink-0"
                aria-label="Stop"
              >
                <Square className="w-4 h-4 text-[#23213A]" fill="currentColor" />
              </button>
              <button
                onClick={() => stepChapter(-1)}
                className="w-10 h-10 rounded-full bg-[#23213A]/10 flex items-center justify-center hover:bg-[#23213A]/20 transition flex-shrink-0"
                aria-label="Previous chapter"
              >
                <SkipBack className="w-4 h-4 text-[#23213A]" />
              </button>
              <button
                onClick={() => stepChapter(1)}
                className="w-10 h-10 rounded-full bg-[#23213A]/10 flex items-center justify-center hover:bg-[#23213A]/20 transition flex-shrink-0"
                aria-label="Next chapter"
              >
                <SkipForward className="w-4 h-4 text-[#23213A]" />
              </button>

              {mode === 'narrator' ? (
                <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                  <span className="text-xs text-[#23213A]/50 tabular-nums w-10">{fmt(audioTime)}</span>
                  <input
                    type="range"
                    min={0}
                    max={audioDuration || 1}
                    value={audioTime}
                    onChange={(e) => handleSeek(Number(e.target.value))}
                    className="flex-1 h-1 accent-[#E3A857]"
                    aria-label="Seek"
                  />
                  <span className="text-xs text-[#23213A]/50 tabular-nums w-10">{fmt(audioDuration)}</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs md:text-sm text-[#23213A]/60">
                  <Volume2 className="w-4 h-4" />
                  <span>Verse {currentVerseIndex + 1} of {verses.length}</span>
                </div>
              )}
            </div>

            {showSettings && (
              <div className="mt-4 pt-4 border-t border-[#23213A]/10 space-y-4">
                <div>
                  <label className="text-xs font-medium text-[#23213A]/70 mb-2 block">
                    Playback Speed: {speechRate}x
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                      <button
                        key={rate}
                        onClick={() => handleRateChange(rate)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                          speechRate === rate
                            ? 'bg-[#E3A857] text-[#171B33]'
                            : 'bg-[#23213A]/10 text-[#23213A]/70 hover:bg-[#23213A]/20'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-[#23213A]/70 mb-2 block">Sleep timer</label>
                  <div className="flex flex-wrap gap-2">
                    {[5, 10, 15, 30, 45, 60].map((min) => (
                      <button
                        key={min}
                        onClick={() => setSleep(sleepMin === min ? null : min)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                          sleepMin === min
                            ? 'bg-[#23213A] text-[#FBF7EE]'
                            : 'bg-[#23213A]/10 text-[#23213A]/70 hover:bg-[#23213A]/20'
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

                {mode === 'tts' && (
                  <div>
                    <label className="text-xs font-medium text-[#23213A]/70 mb-2 block">Voice</label>
                    <select
                      value={selectedVoice?.name || ''}
                      onChange={(e) => {
                        const voice = voices.find((v) => v.name === e.target.value);
                        setSelectedVoice(voice || null);
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-[#23213A]/15 text-sm"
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
        <div className="bg-white p-5 md:p-12 rounded-xl border border-[#23213A]/10 min-h-[60vh] relative">
          {loading ? (
            <div className="flex items-center justify-center h-64">
              <div className="w-8 h-8 border-2 border-[#23213A]/20 border-t-[#23213A] rounded-full animate-spin" />
            </div>
          ) : error ? (
            <p className="text-center text-[#23213A]/50">{error}</p>
          ) : verses.length > 0 ? (
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-lg md:text-xl text-[#23213A] mb-6 border-b border-[#23213A]/10 pb-4">
                {selectedBook?.name} {chapter}
                {selStart !== null && (
                  <span className="ml-3 text-xs font-sans font-medium text-[#E3A857] align-middle">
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
                          ? 'ring-2 ring-[#E3A857]/70'
                          : ''
                      }`}
                      style={hl ? { backgroundColor: MARKER[hl.color] || MARKER.yellow } : undefined}
                    >
                      <span className="text-[#E3A857] font-sans text-sm font-bold mr-2 align-super">
                        {verse.verse}
                        {hl && hl.note ? <StickyNote className="inline-block w-3 h-3 ml-1 text-[#23213A]/40" /> : null}
                      </span>
                      {cleanVerseText(verse.text)}
                    </p>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-center text-[#23213A]/50">
              {selectedBook ? 'Choose a chapter above to begin reading.' : 'Choose a book to begin reading.'}
            </p>
          )}

          {/* Highlight toolbar */}
          {selStart !== null && verses.length > 0 && (
            <div className="sticky bottom-2 mt-6 mx-auto w-fit max-w-full bg-[#23213A] text-[#FBF7EE] rounded-2xl shadow-xl px-4 py-3 space-y-2.5 z-30">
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
                <span className="text-[#FBF7EE]/60">
                  vv. {selStart}{selEnd !== selStart ? `–${selEnd}` : ''}
                </span>
                {editTargetId && (
                  <>
                    <button
                      onClick={() => setNoteOpen((v) => !v)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FBF7EE]/10 hover:bg-[#FBF7EE]/20"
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
                  className="px-2.5 py-1 rounded-full hover:bg-[#FBF7EE]/10 text-[#FBF7EE]/70"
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
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#FBF7EE]/10 text-sm placeholder:text-[#FBF7EE]/40 outline-none focus:ring-1 focus:ring-[#E3A857]"
                  />
                  <button onClick={saveNote} className="px-3 py-1.5 rounded-lg bg-[#E3A857] text-[#171B33] text-xs font-semibold">
                    Save
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* narrator element (kept mounted for the whole session) */}
        <audio
          ref={audioRef}
          preload="auto"
          className="hidden"
          onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setAudioDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            if (stepChapter(1)) resumeAfterLoad.current = true;
          }}
          onError={() => {
            // removeAttribute('src') also fires error — ignore that case
            if (!audioRef.current?.getAttribute('src')) return;
            // No narrator file for this book/chapter — fall back to TTS.
            setIsPlaying(false);
            setMode('tts');
            showToast('Narrator audio unavailable for this chapter — switched to Text-to-Speech.');
          }}
        />

        {toast && (
          <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 bg-[#23213A] text-[#FBF7EE] text-sm px-4 py-2.5 rounded-xl shadow-lg max-w-[90vw]">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}
