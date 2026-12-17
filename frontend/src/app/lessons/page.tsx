'use client';
/* My Lessons: every chapter lesson you reviewed and kept, newest first,
   with your own reflection and links back into the reader. */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { GraduationCap } from 'lucide-react';
import { PageShell, PageHeader, EmptyState, Spinner, btn } from '@/components/ui';
import { LessonCard, type Lesson } from '@/components/ChapterLessons';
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
        subtitle="Lessons you kept from your Bible reading, each linked to related passages across Scripture."
        actions={<Link href="/bible" className={btn('primary', 'px-5 py-2.5')}>Read the Bible</Link>}
      />

      {loading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : error ? (
        <EmptyState icon={GraduationCap} title="My Lessons" message={error} />
      ) : lessons.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="No lessons kept yet"
          message="Open any chapter in the reader, tap Create lessons, then accept the ones you want to keep."
          action={<Link href="/bible" className={btn('gold', 'px-5 py-2.5')}>Open the Bible</Link>}
        />
      ) : (
        <>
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
