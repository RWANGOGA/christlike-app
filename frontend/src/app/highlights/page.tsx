'use client';
/* My Highlights — every marked verse, grouped by chapter, with color chips,
   notes, and jump-to-verse links into the reader. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageShell, PageHeader, Card, btn } from '@/components/ui';
import { api } from '@/lib/api';
import { Highlighter, Trash2, MessageSquareText } from 'lucide-react';

interface HighlightItem {
  id: number;
  translation: string;
  book_id: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  color: string;
  note: string | null;
  created_at: string | null;
}

const CHIP: Record<string, string> = {
  yellow: '#fde68a',
  green: '#bbf7d0',
  blue: '#bfdbfe',
  pink: '#fbcfe8',
  orange: '#fed7aa',
  purple: '#ddd6fe',
};

const getToken = () => (typeof window !== 'undefined' ? localStorage.getItem('token') : null);

export default function HighlightsPage() {
  const [items, setItems] = useState<HighlightItem[]>([]);
  const [bookNames, setBookNames] = useState<Record<string, string>>({});
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!getToken()) {
      setError('Sign in to see your highlighted verses.');
      setLoading(false);
      return;
    }
    api.get('/api/bible/books')
      .then((books: { bookid: string; name: string }[]) => {
        setBookNames(Object.fromEntries(books.map((b) => [b.bookid, b.name])));
      })
      // books endpoint is public — fall back to raw ids if it fails
      .catch(() => setBookNames({}));
  }, []);

  useEffect(() => {
    if (!getToken()) return;
    setLoading(true);
    api.get(`/api/bible/highlights/mine?page=${page}&page_size=100`)
      .then((data: { items: HighlightItem[]; total: number }) => {
        setItems(data.items);
        setTotal(data.total);
        setError('');
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [page]);

  const remove = async (id: number) => {
    if (!confirm('Remove this highlight?')) return;
    try {
      await api.del(`/api/bible/highlights/${id}`);
      setItems((prev) => {
        const next = prev.filter((h) => h.id !== id);
        setTotal((t) => Math.max(0, t - 1));
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove highlight');
    }
  };

  // Group by book+chapter, preserving newest-first page order
  const groups: { key: string; book_id: string; chapter: number; rows: HighlightItem[] }[] = [];
  const byKey = new Map<string, number>();
  for (const h of items) {
    const key = `${h.book_id}:${h.chapter}`;
    if (!byKey.has(key)) {
      byKey.set(key, groups.length);
      groups.push({ key, book_id: h.book_id, chapter: h.chapter, rows: [] });
    }
    groups[byKey.get(key)!].rows.push(h);
  }

  const refLabel = (h: HighlightItem) =>
    `${bookNames[h.book_id] || h.book_id} ${h.chapter}:${h.verse_end > h.verse_start ? `${h.verse_start}-${h.verse_end}` : h.verse_start}`;

  return (
    <PageShell width="lg">
      <PageHeader
        back={{ href: '/bible', label: 'Back to Bible' }}
        eyebrow="Study"
        title="My Highlights"
        subtitle={`${total} marked ${total === 1 ? 'passage' : 'passages'} across your reading`}
      />

      {error && (
        <Card className="p-4 mb-6 border-red-200 bg-red-50">
          <p className="text-sm text-red-700">
            {error} {!getToken() && <Link href="/" className="underline font-medium">Sign in</Link>}
          </p>
        </Card>
      )}

      {loading ? (
        <p className="mt-10 text-center text-ink/50">Loading your highlights…</p>
      ) : groups.length === 0 && !error ? (
        <Card className="mt-6 px-6 py-14 text-center">
          <div className="w-14 h-14 rounded-2xl bg-gold/12 flex items-center justify-center mx-auto mb-4">
            <Highlighter className="w-7 h-7 text-gold" strokeWidth={1.5} />
          </div>
          <p className="font-display text-lg text-ink">No highlights yet</p>
          <p className="text-sm text-ink/50 mt-1.5 max-w-sm mx-auto">
            Tap a verse in the reader to mark it with color — like a real study Bible.
          </p>
          <Link href="/bible" className={btn('primary', 'mt-6 px-6 py-2.5')}>Open the Bible</Link>
        </Card>
      ) : (
        <div className="mt-2 space-y-8">
          {groups.map((g) => (
            <section key={g.key}>
              <h2 className="font-display text-lg text-ink mb-3">
                {bookNames[g.book_id] || g.book_id} <span className="text-ink/40">ch. {g.chapter}</span>
              </h2>
              <div className="space-y-3">
                {g.rows
                  .slice()
                  .sort((a, b) => a.verse_start - b.verse_start)
                  .map((h) => (
                    <div
                      key={h.id}
                      className="bg-cream rounded-2xl border border-ink/[0.06] p-4 flex items-start gap-3"
                      style={{ borderLeft: `5px solid ${CHIP[h.color] || '#fde68a'}` }}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-ink">{refLabel(h)}</span>
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-ink/10"
                            style={{ backgroundColor: CHIP[h.color] || '#fde68a' }}
                            title={h.color}
                          />
                        </div>
                        {h.note && (
                          <p className="mt-1.5 text-sm text-ink/70 flex items-start gap-1.5">
                            <MessageSquareText className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-gold" />
                            <span className="italic">{h.note}</span>
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <Link
                          href={`/bible?book=${h.book_id}&chapter=${h.chapter}&verse=${h.verse_start}&translation=${h.translation}`}
                          className={btn('primary', 'px-3 py-1.5 text-xs')}
                        >
                          Go to verse
                        </Link>
                        <button
                          onClick={() => remove(h.id)}
                          className="p-2 rounded-lg text-ink/40 hover:text-red-600 hover:bg-red-50 transition"
                          aria-label="Remove highlight"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </section>
          ))}

          {total > items.length && (
            <div className="text-center">
              <button onClick={() => setPage((p) => p + 1)} disabled={loading} className={btn('secondary', 'px-5 py-2.5')}>
                Load more ({total - items.length} remaining)
              </button>
            </div>
          )}
        </div>
      )}
    </PageShell>
  );
}
