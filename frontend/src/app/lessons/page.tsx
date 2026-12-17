'use client';
/* My Lessons: every chapter lesson you reviewed and kept, newest first,
   with your own reflection and links back into the reader. */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { GraduationCap, NotebookPen, ChevronDown, BookOpen } from 'lucide-react';
import { PageShell, PageHeader, EmptyState, Spinner, btn } from '@/components/ui';
import { LessonCard, type Lesson } from '@/components/ChapterLessons';
import { NotesView, type ChapterNote } from '@/components/ChapterNotes';
import { api, API_URL } from '@/lib/api';

const PAGE_SIZE = 20;
const getToken = () => (typeof window !== 'undefined' ? localStorage.getItem('token') : null);

export default function LessonsPage() {
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [bookNames, setBookNames] = useState<Record<string, string>>({});
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [notes, setNotes] = useState<ChapterNote[]>([]);
  const [openNote, setOpenNote] = useState<number | null>(null);

  useEffect(() => {
    if (!getToken()) return;
    api.get('/api/bible/notes/mine?page_size=50').then((d) => setNotes(d.items)).catch(() => {});
  }, []);
  const bookList = useMemo(() => Object.entries(bookNames).map(([bookid, name]) => ({ bookid, name })), [bookNames]);

  useEffect(() => {
    fetch(`${API_URL}/api/bible/books`)
      .then((r) => (r.ok ? r.json() : []))
      .then((books: { bookid: string; name: string }[]) =>
        setBookNames(Object.fromEntries(books.map((b) => [b.bookid, b.name]))))
      .catch(() => setBookNames({}));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!getToken()) {
        setError('Sign in to see the lessons you have kept.');
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const data = await api.get(`/api/bible/lessons/mine?status=accepted&page=${page}&page_size=${PAGE_SIZE}`);
        if (cancelled) return;
        setLessons(data.items);
        setTotal(data.total);
      } catch {
        if (!cancelled) setError('Could not load your lessons.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [page]);

  const books = useMemo(() => Array.from(new Set(lessons.map((l) => l.book_id))), [lessons]);
  const shown = filter ? lessons.filter((l) => l.book_id === filter) : lessons;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const remove = async (l: Lesson) => {
    await api.del(`/api/bible/lessons/${l.id}`);
    setLessons((ls) => ls.filter((x) => x.id !== l.id));
    setTotal((t) => t - 1);
  };

  const saveNote = async (l: Lesson, note: string) => {
    const updated: Lesson = await api.patch(`/api/bible/lessons/${l.id}`, { note });
    setLessons((ls) => ls.map((x) => (x.id === l.id ? updated : x)));
  };

  return (
    <PageShell width="md">
      <PageHeader
        eyebrow="Scripture"
        title="My Lessons"
        subtitle="Fellowship notes and lessons you kept from your Bible reading, each linked to related passages across Scripture."
        actions={<Link href="/bible" className={btn('primary', 'px-5 py-2.5')}>Read the Bible</Link>}
      />

      {loading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : error ? (
        <EmptyState icon={GraduationCap} title="My Lessons" message={error} />
      ) : lessons.length === 0 && notes.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="No lessons kept yet"
          message="Open any chapter in the reader, tap Make notes under the chapter, then save the notes you want to keep."
          action={<Link href="/bible" className={btn('gold', 'px-5 py-2.5')}>Open the Bible</Link>}
        />
      ) : (
        <>
          {notes.length > 0 && (
            <section className="mb-10">
              <h2 className="flex items-center gap-2 font-display text-xl text-ink mb-4"><NotebookPen className="w-5 h-5 text-gold-deep" /> Fellowship notes</h2>
              <div className="space-y-3">
                {notes.map((n) => {
                  const name = bookNames[n.book_id] || n.book_id;
                  const isOpen = openNote === n.id;
                  return (
                    <article key={n.id} className="rounded-2xl border border-ink/[0.08] bg-white overflow-hidden">
                      <button onClick={() => setOpenNote(isOpen ? null : n.id)} aria-expanded={isOpen} className="w-full text-left px-4 md:px-5 py-4 flex items-start gap-3 hover:bg-cream/60 transition">
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-gold-deep">{name} {n.chapter} · {n.translation}</p>
                          <p className="font-display text-lg text-ink leading-snug mt-0.5">{n.notes.title}</p>
                          {n.notes.big_idea && !isOpen && <p className="text-sm text-ink/55 mt-1 line-clamp-2">{n.notes.big_idea}</p>}
                        </div>
                        <ChevronDown className={`w-5 h-5 text-ink/30 mt-1 transition ${isOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {isOpen && (
                        <div className="px-4 md:px-5 pb-5 border-t border-ink/5 pt-5 bg-parchment/40">
                          <NotesView note={n} bookName={name} books={bookList} />
                          {n.personal_note && (
                            <p className="mt-5 text-sm text-ink/75 bg-white border border-ink/[0.08] rounded-xl px-4 py-3"><span className="font-semibold">My reflection: </span>{n.personal_note}</p>
                          )}
                          <div className="flex flex-wrap gap-2 mt-5">
                            <Link href={`/bible?book=${n.book_id}&chapter=${n.chapter}&translation=${n.translation}`} className={btn('primary', 'px-4 py-2 text-sm')}><BookOpen className="w-4 h-4" /> Open {name} {n.chapter}</Link>
                            <button onClick={async () => { if (!confirm('Delete these notes?')) return; await api.del(`/api/bible/notes/${n.id}`); setNotes((x) => x.filter((y) => y.id !== n.id)); }}
                              className={btn('ghost', 'px-4 py-2 text-sm text-red-600')}>Delete</button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}
          {lessons.length > 0 && notes.length > 0 && <h2 className="flex items-center gap-2 font-display text-xl text-ink mb-4"><GraduationCap className="w-5 h-5 text-gold-deep" /> Earlier lessons</h2>}
          {books.length > 1 && (
            <div className="flex flex-wrap gap-2 mb-5">
              <button onClick={() => setFilter('')} className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${!filter ? 'bg-ink text-cream border-ink' : 'border-ink/15 text-ink/70 hover:bg-ink/5'}`}>
                All <span className="opacity-60">({lessons.length})</span>
              </button>
              {books.map((b) => (
                <button key={b} onClick={() => setFilter(b)} className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${filter === b ? 'bg-ink text-cream border-ink' : 'border-ink/15 text-ink/70 hover:bg-ink/5'}`}>
                  {bookNames[b] || b}
                </button>
              ))}
            </div>
          )}
          <div className="space-y-4">
            {shown.map((l) => (
              <LessonCard
                key={l.id}
                lesson={l}
                bookName={bookNames[l.book_id] || l.book_id}
                onDiscard={remove}
                onSaveNote={saveNote}
                showOpenInReader
              />
            ))}
          </div>
          {pages > 1 && (
            <div className="flex items-center justify-center gap-3 mt-8">
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className={btn('secondary', 'px-4 py-2')}>Previous</button>
              <span className="text-sm text-ink/50">Page {page} of {pages}</span>
              <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className={btn('secondary', 'px-4 py-2')}>Next</button>
            </div>
          )}
        </>
      )}
    </PageShell>
  );
}
