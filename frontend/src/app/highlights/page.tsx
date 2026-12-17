'use client';
/* My Highlights — every marked passage with its verse text, grouped by
   chapter. Filter by color, edit notes and colors in place, jump back into
   the reader. */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PageShell, PageHeader, Card, Spinner, btn, textareaCls } from '@/components/ui';
import { api, API_URL } from '@/lib/api';
import { Highlighter, Trash2, MessageSquareText, Pencil, ArrowUpRight, Search } from 'lucide-react';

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

// Same marker inks as the reader
const INK: Record<string, string> = {
  yellow: 'rgba(253, 230, 138, 0.85)',
  green: 'rgba(187, 247, 208, 0.85)',
  blue: 'rgba(191, 219, 254, 0.85)',
  pink: 'rgba(251, 207, 232, 0.85)',
  orange: 'rgba(254, 215, 170, 0.85)',
  purple: 'rgba(221, 214, 254, 0.85)',
};
const COLORS = Object.keys(INK);
const PAGE_SIZE = 100;

const getToken = () => (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
const chapterKey = (h: { translation: string; book_id: string; chapter: number }) =>
  `${h.translation}:${h.book_id}:${h.chapter}`;

export default function HighlightsPage() {
  const [items, setItems] = useState<HighlightItem[]>([]);
  const [bookNames, setBookNames] = useState<Record<string, string>>({});
  const [texts, setTexts] = useState<Record<string, Record<number, string>>>({});
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [color, setColor] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [draftNote, setDraftNote] = useState('');

  useEffect(() => {
    fetch(`${API_URL}/api/bible/books`)
      .then((r) => (r.ok ? r.json() : []))
      .then((books: { bookid: string; name: string }[]) =>
        setBookNames(Object.fromEntries(books.map((b) => [b.bookid, b.name]))))
      .catch(() => setBookNames({}));
  }, []);

  // Pages append (page 2 used to replace page 1).
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!getToken()) {
        setError('Sign in to see your highlighted verses.');
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const data: { items: HighlightItem[]; total: number } =
          await api.get(`/api/bible/highlights/mine?page=${page}&page_size=${PAGE_SIZE}`);
        if (cancelled) return;
        setItems((prev) => (page === 1 ? data.items : [...prev, ...data.items.filter((h) => !prev.some((p) => p.id === h.id))]));
        setTotal(data.total);
        setError('');
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load highlights.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [page]);

  // Verse text for each chapter we show (cached by the API).
  useEffect(() => {
    const missing = Array.from(new Set(items.map(chapterKey))).filter((k) => !(k in texts));
    if (!missing.length) return;
    let cancelled = false;
    Promise.all(missing.map(async (k) => {
      const [translation, book, chapter] = k.split(':');
      try {
        const r = await fetch(`${API_URL}/api/bible/chapter/${book}/${chapter}?translation=${translation}`);
        const verses: { verse: number; text: string }[] = r.ok ? await r.json() : [];
        return [k, Object.fromEntries(verses.map((v) => [v.verse, v.text]))] as const;
      } catch {
        return [k, {}] as const;
      }
    })).then((rows) => {
      if (!cancelled) setTexts((prev) => ({ ...prev, ...Object.fromEntries(rows) }));
    });
    return () => { cancelled = true; };
  }, [items, texts]);

  const passageText = (h: HighlightItem): string | null => {
    const chapter = texts[chapterKey(h)];
    if (!chapter) return null;
    const parts: string[] = [];
    for (let v = h.verse_start; v <= Math.min(h.verse_end, h.verse_start + 5); v++) {
      if (chapter[v]) parts.push(chapter[v]);
    }
    if (h.verse_end > h.verse_start + 5) parts.push('…');
    return parts.join(' ');
  };

  const refLabel = (h: HighlightItem) =>
    `${bookNames[h.book_id] || h.book_id} ${h.chapter}:${h.verse_start}${h.verse_end > h.verse_start ? `–${h.verse_end}` : ''}`;

  const remove = async (id: number) => {
    if (!confirm('Remove this highlight?')) return;
    try {
      await api.del(`/api/bible/highlights/${id}`);
      setItems((prev) => prev.filter((h) => h.id !== id));
      setTotal((t) => Math.max(0, t - 1));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove highlight');
    }
  };

  const update = async (id: number, body: { color?: string; note?: string }) => {
    try {
      const updated = await api.patch(`/api/bible/highlights/${id}`, body);
      setItems((prev) => prev.map((h) => (h.id === id ? { ...h, color: updated.color, note: updated.note } : h)));
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update highlight');
    }
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const h of items) c[h.color] = (c[h.color] || 0) + 1;
    return c;
  }, [items]);

  const q = query.trim().toLowerCase();
  const visible = items.filter((h) => {
    if (color && h.color !== color) return false;
    if (!q) return true;
    return (
      refLabel(h).toLowerCase().includes(q) ||
      (h.note || '').toLowerCase().includes(q) ||
      (passageText(h) || '').toLowerCase().includes(q)
    );
  });

  // Group by chapter, newest-first order of first appearance
  const groups: { key: string; h: HighlightItem; rows: HighlightItem[] }[] = [];
  const byKey = new Map<string, number>();
  for (const h of visible) {
    const key = chapterKey(h);
    if (!byKey.has(key)) {
      byKey.set(key, groups.length);
      groups.push({ key, h, rows: [] });
    }
    groups[byKey.get(key)!].rows.push(h);
  }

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

      {items.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink/40" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search verses, references or notes…"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-ink/15 bg-white text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition"
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter by color">
            <button
              onClick={() => setColor(null)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${!color ? 'bg-ink text-cream border-ink' : 'border-ink/15 text-ink/70 hover:bg-ink/5'}`}
            >
              All
            </button>
            {COLORS.filter((c) => counts[c]).map((c) => (
              <button
                key={c}
                onClick={() => setColor(color === c ? null : c)}
                aria-pressed={color === c}
                title={`${c} (${counts[c]})`}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium border transition ${color === c ? 'border-ink' : 'border-ink/15 hover:bg-ink/5'}`}
              >
                <span className="w-3.5 h-3.5 rounded-full border border-ink/10" style={{ backgroundColor: INK[c] }} />
                {counts[c]}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : items.length === 0 && !error ? (
        <Card className="mt-6 px-6 py-14 text-center">
          <div className="w-14 h-14 rounded-2xl bg-gold/12 flex items-center justify-center mx-auto mb-4">
            <Highlighter className="w-7 h-7 text-gold" strokeWidth={1.5} />
          </div>
          <p className="font-display text-lg text-ink">No highlights yet</p>
          <p className="text-sm text-ink/50 mt-1.5 max-w-sm mx-auto">
            Tap a verse in the reader to mark it with color, like a real study Bible.
          </p>
          <Link href="/bible" className={btn('primary', 'mt-6 px-6 py-2.5')}>Open the Bible</Link>
        </Card>
      ) : groups.length === 0 && items.length > 0 ? (
        <p className="text-center text-sm text-ink/50 py-10">No highlights match. Try another color or search.</p>
      ) : (
        <div className="space-y-8">
          {groups.map((g) => (
            <section key={g.key}>
              <h2 className="font-display text-lg text-ink mb-3 flex items-baseline gap-2">
                {bookNames[g.h.book_id] || g.h.book_id} {g.h.chapter}
                <span className="text-xs font-sans font-medium text-ink/40">{g.h.translation}</span>
              </h2>
              <div className="space-y-3">
                {g.rows
                  .slice()
                  .sort((a, b) => a.verse_start - b.verse_start)
                  .map((h) => {
                    const text = passageText(h);
                    return (
                      <article key={h.id} className="bg-white rounded-2xl border border-ink/[0.08] p-4 md:p-5">
                        <div className="flex items-start justify-between gap-3">
                          <Link
                            href={`/bible?book=${h.book_id}&chapter=${h.chapter}&verse=${h.verse_start}&translation=${h.translation}`}
                            className="inline-flex items-center gap-1 text-sm font-semibold text-ink hover:text-gold-deep"
                          >
                            {refLabel(h)} <ArrowUpRight className="w-3.5 h-3.5" />
                          </Link>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            {COLORS.map((c) => (
                              <button
                                key={c}
                                onClick={() => c !== h.color && update(h.id, { color: c })}
                                aria-label={`Change color to ${c}`}
                                className={`w-4 h-4 rounded-full border transition hover:scale-125 ${c === h.color ? 'border-ink ring-2 ring-ink/20' : 'border-ink/10'}`}
                                style={{ backgroundColor: INK[c] }}
                              />
                            ))}
                          </div>
                        </div>

                        <p className="mt-2 font-serif text-[15px] leading-relaxed text-ink/85">
                          {text === null ? (
                            <span className="inline-block w-2/3 h-4 rounded bg-ink/5 animate-pulse" />
                          ) : (
                            <mark className="rounded px-1 py-0.5 text-ink" style={{ backgroundColor: INK[h.color] || INK.yellow, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>
                              {text || 'Verse text unavailable.'}
                            </mark>
                          )}
                        </p>

                        {editing === h.id ? (
                          <div className="mt-3 space-y-2">
                            <textarea
                              value={draftNote}
                              onChange={(e) => setDraftNote(e.target.value)}
                              rows={3}
                              className={textareaCls}
                              placeholder="Your note on this passage…"
                              autoFocus
                            />
                            <div className="flex gap-2">
                              <button onClick={() => update(h.id, { note: draftNote })} className={btn('gold', 'px-4 py-2')}>Save note</button>
                              <button onClick={() => setEditing(null)} className={btn('ghost', 'px-4 py-2')}>Cancel</button>
                            </div>
                          </div>
                        ) : h.note ? (
                          <p className="mt-3 text-sm text-ink/70 flex items-start gap-1.5">
                            <MessageSquareText className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-gold" />
                            <span className="italic">{h.note}</span>
                          </p>
                        ) : null}

                        {editing !== h.id && (
                          <div className="mt-3 flex items-center gap-1 text-xs">
                            <button
                              onClick={() => { setEditing(h.id); setDraftNote(h.note || ''); }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-ink/55 hover:text-ink hover:bg-ink/5"
                            >
                              <Pencil className="w-3.5 h-3.5" /> {h.note ? 'Edit note' : 'Add note'}
                            </button>
                            <button
                              onClick={() => remove(h.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-ink/40 hover:text-red-600 hover:bg-red-50"
                              aria-label="Remove highlight"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Remove
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
              </div>
            </section>
          ))}

          {total > items.length && (
            <div className="text-center">
              <button onClick={() => setPage((p) => p + 1)} disabled={loading} className={btn('secondary', 'px-5 py-2.5')}>
                {loading ? 'Loading…' : `Load more (${total - items.length} remaining)`}
              </button>
            </div>
          )}
        </div>
      )}
    </PageShell>
  );
}
