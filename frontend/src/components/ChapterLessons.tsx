'use client';
/* Chapter lessons: study lessons drawn from the chapter being read, each one
   connected to other books through real cross references. Lessons arrive as
   drafts; the reader reviews each and keeps (accepts) or discards it. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  GraduationCap, WandSparkles, RefreshCw, Check, X, ChevronDown, Quote,
  ArrowUpRight, NotebookPen, Sparkles, BookOpenCheck,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Spinner, btn, textareaCls } from '@/components/ui';

export interface LessonConnection {
  id: string;
  book_id: string;
  book_name: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  reference: string;
  text: string;
  why: string | null;
  score: number;
  from_verse: number;
}

export interface Lesson {
  id: number;
  translation: string;
  book_id: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  key_verse: number | null;
  key_verse_text: string | null;
  title: string;
  summary: string | null;
  explanation: string | null;
  application: string | null;
  reflection_question: string | null;
  prayer: string | null;
  connections: LessonConnection[];
  source: 'ai' | 'study';
  status: 'draft' | 'accepted';
  note: string | null;
  created_at: string | null;
  accepted_at: string | null;
}

const getToken = () => (typeof window !== 'undefined' ? localStorage.getItem('token') : null);

const passageLabel = (bookName: string, l: Lesson) =>
  `${bookName} ${l.chapter}:${l.verse_start}${l.verse_end > l.verse_start ? `–${l.verse_end}` : ''}`;

const readerHref = (book: string, chapter: number, verse: number, translation: string) =>
  `/bible?book=${book}&chapter=${chapter}&verse=${verse}&translation=${translation}`;

function PassageLink({
  lesson,
  verse,
  onJumpToVerse,
  children,
}: {
  lesson: Lesson;
  verse: number;
  onJumpToVerse?: (verse: number) => void;
  children: React.ReactNode;
}) {
  const cls = 'hover:text-gold-deep hover:underline underline-offset-2';
  return onJumpToVerse ? (
    <button onClick={() => onJumpToVerse(verse)} className={cls}>{children}</button>
  ) : (
    <Link href={readerHref(lesson.book_id, lesson.chapter, verse, lesson.translation)} className={cls}>{children}</Link>
  );
}

/* ---------- one lesson ---------- */
export function LessonCard({
  lesson,
  bookName,
  onAccept,
  onDiscard,
  onSaveNote,
  onJumpToVerse,
  defaultOpen = false,
  showOpenInReader = false,
}: {
  lesson: Lesson;
  bookName: string;
  onAccept?: (l: Lesson) => void;
  onDiscard: (l: Lesson) => void;
  onSaveNote?: (l: Lesson, note: string) => void;
  onJumpToVerse?: (verse: number) => void;
  defaultOpen?: boolean;
  showOpenInReader?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [note, setNote] = useState(lesson.note || '');
  const [editingNote, setEditingNote] = useState(false);
  const isDraft = lesson.status === 'draft';
  const passage = passageLabel(bookName, lesson);

  return (
    <article
      className={`rounded-2xl border bg-white transition ${
        isDraft ? 'border-dashed border-gold/50' : 'border-ink/10'
      }`}
    >
      {/* header */}
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full text-left px-5 pt-5 pb-4 flex items-start gap-4"
        aria-expanded={open}
      >
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${isDraft ? 'bg-gold/12' : 'bg-emerald-50'}`}>
          {isDraft ? <GraduationCap className="w-5 h-5 text-gold" strokeWidth={1.6} /> : <BookOpenCheck className="w-5 h-5 text-emerald-600" strokeWidth={1.6} />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="text-xs font-medium text-ink/50">{passage}</span>
            {isDraft ? <Badge tone="gold">Draft</Badge> : <Badge tone="green">Kept</Badge>}
            {lesson.source === 'ai' && (
              <Badge tone="neutral"><Sparkles className="w-3 h-3" /> AI-written</Badge>
            )}
          </div>
          <h3 className="font-display text-lg text-ink leading-snug">{lesson.title}</h3>
          {lesson.summary && <p className="text-sm text-ink/60 mt-1 leading-relaxed">{lesson.summary}</p>}
        </div>
        <ChevronDown className={`w-5 h-5 text-ink/35 flex-shrink-0 mt-1 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="px-5 pb-5 space-y-5">
          {/* key verse */}
          {lesson.key_verse_text && lesson.key_verse && (
            <blockquote className="relative rounded-xl bg-cream border-l-4 border-gold px-5 py-4">
              <Quote className="absolute top-3 right-3 w-4 h-4 text-gold/40" />
              <p className="font-serif text-[15px] md:text-base text-ink leading-relaxed">{lesson.key_verse_text}</p>
              <p className="text-xs font-medium text-gold-deep mt-2">
                <PassageLink lesson={lesson} verse={lesson.key_verse} onJumpToVerse={onJumpToVerse}>
                  Key verse · {bookName} {lesson.chapter}:{lesson.key_verse}
                </PassageLink>
              </p>
            </blockquote>
          )}

          {lesson.explanation && (
            <p className="text-[15px] text-ink/80 leading-relaxed">{lesson.explanation}</p>
          )}

          {/* connections */}
          {lesson.connections.length > 0 && (
            <section>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink/45 mb-3">Connections across Scripture</h4>
              <ol className="relative space-y-3 pl-5 before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-gold/30">
                {lesson.connections.map((c) => (
                  <li key={c.id} className="relative">
                    <span className="absolute -left-5 top-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-gold" />
                    <div className="rounded-xl border border-ink/[0.07] bg-parchment/60 px-4 py-3">
                      <div className="flex items-center justify-between gap-3 mb-1">
                        <Link
                          href={readerHref(c.book_id, c.chapter, c.verse_start, lesson.translation)}
                          className="inline-flex items-center gap-1 text-sm font-semibold text-ink hover:text-gold-deep"
                        >
                          {c.reference} <ArrowUpRight className="w-3.5 h-3.5" />
                        </Link>
                        <span className="text-[11px] text-ink/40 whitespace-nowrap">from v. {c.from_verse}</span>
                      </div>
                      <p className="font-serif text-sm text-ink/75 leading-relaxed">{c.text}</p>
                      {c.why && <p className="text-xs text-ink/55 mt-2">{c.why}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {lesson.application && (
            <section>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink/45 mb-1.5">Live it out</h4>
              <p className="text-[15px] text-ink/80 leading-relaxed">{lesson.application}</p>
            </section>
          )}

          {lesson.reflection_question && (
            <div className="rounded-xl bg-ink text-cream px-5 py-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gold mb-1">Reflect</p>
              <p className="text-[15px] leading-relaxed">{lesson.reflection_question}</p>
            </div>
          )}

          {lesson.prayer && (
            <section>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink/45 mb-1.5">Pray</h4>
              <p className="font-serif italic text-[15px] text-ink/75 leading-relaxed">{lesson.prayer}</p>
            </section>
          )}

          {/* your note (kept lessons) */}
          {!isDraft && onSaveNote && (
            <section>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink/45 mb-1.5 flex items-center gap-1.5">
                <NotebookPen className="w-3.5 h-3.5" /> Your reflection
              </h4>
              {editingNote ? (
                <div className="space-y-2">
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={3}
                    placeholder="What is God showing you through this?"
                    className={textareaCls}
                  />
                  <div className="flex gap-2">
                    <button onClick={() => { onSaveNote(lesson, note); setEditingNote(false); }} className={btn('gold', 'px-4 py-2')}>Save</button>
                    <button onClick={() => { setNote(lesson.note || ''); setEditingNote(false); }} className={btn('ghost', 'px-4 py-2')}>Cancel</button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setEditingNote(true)} className="w-full text-left text-sm text-ink/70 rounded-xl border border-dashed border-ink/15 px-4 py-3 hover:bg-ink/[0.03]">
                  {lesson.note || 'Add your own reflection…'}
                </button>
              )}
            </section>
          )}

          {/* actions */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {isDraft && onAccept && (
              <button onClick={() => onAccept(lesson)} className={btn('gold', 'px-4 py-2')}>
                <Check className="w-4 h-4" /> Accept &amp; keep
              </button>
            )}
            <button onClick={() => onDiscard(lesson)} className={btn(isDraft ? 'secondary' : 'ghost', 'px-4 py-2')}>
              <X className="w-4 h-4" /> {isDraft ? 'Discard' : 'Remove'}
            </button>
            {showOpenInReader && (
              <Link href={readerHref(lesson.book_id, lesson.chapter, lesson.verse_start, lesson.translation)} className={btn('ghost', 'px-4 py-2 ml-auto')}>
                Open in reader <ArrowUpRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        </div>
      )}

      {/* quick actions while collapsed */}
      {!open && isDraft && onAccept && (
        <div className="px-5 pb-4 -mt-1 flex gap-2">
          <button onClick={() => setOpen(true)} className={btn('secondary', 'px-3 py-1.5 text-xs')}>Review</button>
          <button onClick={() => onAccept(lesson)} className={btn('gold', 'px-3 py-1.5 text-xs')}><Check className="w-3.5 h-3.5" /> Accept</button>
          <button onClick={() => onDiscard(lesson)} className={btn('ghost', 'px-3 py-1.5 text-xs')}>Discard</button>
        </div>
      )}
    </article>
  );
}

/* ---------- panel shown under the chapter in the reader ---------- */
export default function ChapterLessons({
  translation,
  bookId,
  bookName,
  chapter,
  onJumpToVerse,
}: {
  translation: string;
  bookId: string;
  bookName: string;
  chapter: number;
  onJumpToVerse: (verse: number) => void;
}) {
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const signedIn = !!getToken();

  // The panel is keyed by chapter in the reader, so it remounts per chapter.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!getToken()) return;
      setLoading(true);
      try {
        const data = await api.get(`/api/bible/lessons?book=${bookId}&chapter=${chapter}&translation=${translation}`);
        if (!cancelled) setLessons(data.items);
      } catch {
        if (!cancelled) setLessons([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [bookId, chapter, translation]);

  const generate = async () => {
    setGenerating(true);
    setError('');
    setInfo('');
    try {
      const data = await api.post('/api/bible/lessons/generate', { translation, book_id: bookId, chapter });
      setLessons(data.items);
      setInfo(
        data.ai
          ? 'Review each lesson, then keep the ones that speak to you.'
          : 'These study lessons are built from the chapter’s sections and the passages readers most often connect with them. Review each one and keep what helps.'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not create lessons. Please try again.');
    } finally {
      setGenerating(false);
    }
  };

  const accept = async (l: Lesson) => {
    try {
      const updated: Lesson = await api.patch(`/api/bible/lessons/${l.id}`, { status: 'accepted' });
      setLessons((ls) => ls.map((x) => (x.id === l.id ? updated : x)));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not keep this lesson.');
    }
  };

  const discard = async (l: Lesson) => {
    try {
      await api.del(`/api/bible/lessons/${l.id}`);
      setLessons((ls) => ls.filter((x) => x.id !== l.id));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not discard this lesson.');
    }
  };

  const saveNote = async (l: Lesson, note: string) => {
    try {
      const updated: Lesson = await api.patch(`/api/bible/lessons/${l.id}`, { note });
      setLessons((ls) => ls.map((x) => (x.id === l.id ? updated : x)));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save your reflection.');
    }
  };

  const acceptAll = async () => {
    for (const l of lessons.filter((x) => x.status === 'draft')) await accept(l);
  };

  const drafts = lessons.filter((l) => l.status === 'draft');
  const kept = lessons.filter((l) => l.status === 'accepted');

  return (
    <section className="mt-8 rounded-2xl border border-ink/10 bg-cream overflow-hidden">
      {/* hero */}
      <div className="px-5 md:px-8 py-6 bg-gradient-to-br from-ink to-night text-cream">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex-1">
            <p className="text-[13px] font-medium text-gold mb-1 flex items-center gap-1.5">
              <GraduationCap className="w-4 h-4" /> Chapter lessons
            </p>
            <h2 className="font-display text-2xl leading-tight">Lessons from {bookName} {chapter}</h2>
            <p className="text-cream/60 text-sm mt-1.5 max-w-lg">
              Key truths from this chapter, linked to the rest of the Bible. Review them and keep the ones you want to remember.
            </p>
          </div>
          {signedIn && (
            <button
              onClick={generate}
              disabled={generating}
              className={btn('gold', 'px-5 py-2.5 flex-shrink-0')}
            >
              {generating ? <Spinner className="w-4 h-4 text-night" /> : lessons.length ? <RefreshCw className="w-4 h-4" /> : <WandSparkles className="w-4 h-4" />}
              {generating ? 'Finding connections…' : drafts.length || kept.length ? 'New drafts' : 'Create lessons'}
            </button>
          )}
        </div>
      </div>

      <div className="px-5 md:px-8 py-6 space-y-6">
        {!signedIn && (
          <p className="text-sm text-ink/60">Sign in to create lessons from this chapter and keep them in your library.</p>
        )}
        {error && <p className="text-sm border rounded-xl px-4 py-3 bg-red-50 border-red-200 text-red-700">{error}</p>}
        {info && <p className="text-sm border rounded-xl px-4 py-3 bg-gold/10 border-gold/25 text-gold-deep">{info}</p>}

        {signedIn && loading && !lessons.length && (
          <div className="flex justify-center py-6"><Spinner /></div>
        )}

        {signedIn && !loading && !generating && lessons.length === 0 && (
          <div className="text-center py-6">
            <p className="text-sm text-ink/55 max-w-md mx-auto">
              Tap <span className="font-medium text-ink">Create lessons</span> to get lessons from {bookName} {chapter}, each linked to related passages in other books.
            </p>
          </div>
        )}

        {drafts.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-ink">To review <span className="text-ink/40 font-normal">({drafts.length})</span></h3>
              {drafts.length > 1 && (
                <button onClick={acceptAll} className="text-xs font-medium text-gold-deep hover:underline">Accept all</button>
              )}
            </div>
            <div className="space-y-3">
              {drafts.map((l, i) => (
                <LessonCard
                  key={l.id}
                  lesson={l}
                  bookName={bookName}
                  onAccept={accept}
                  onDiscard={discard}
                  onJumpToVerse={onJumpToVerse}
                  defaultOpen={i === 0}
                />
              ))}
            </div>
          </div>
        )}

        {kept.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-ink">Kept <span className="text-ink/40 font-normal">({kept.length})</span></h3>
              <Link href="/lessons" className="text-xs font-medium text-gold-deep hover:underline">All my lessons →</Link>
            </div>
            <div className="space-y-3">
              {kept.map((l) => (
                <LessonCard
                  key={l.id}
                  lesson={l}
                  bookName={bookName}
                  onDiscard={discard}
                  onSaveNote={saveNote}
                  onJumpToVerse={onJumpToVerse}
                />
              ))}
            </div>
          </div>
        )}

        <p className="text-[11px] text-ink/40">
          Connections: <a href="https://www.openbible.info/labs/cross-references/" target="_blank" rel="noreferrer" className="underline">OpenBible.info cross references</a> (CC BY), via bible.helloao.org.
        </p>
      </div>
    </section>
  );
}
