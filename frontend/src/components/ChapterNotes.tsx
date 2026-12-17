'use client';
/* Fellowship notes for the chapter being read: the big idea, "We learn…"
   points with the key words highlighted, links to where Scripture says more,
   living it out, questions for the group, a prayer and a memory verse.
   Notes arrive as a draft: take out any point you don't want, then save. */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  NotebookPen, WandSparkles, RefreshCw, Bookmark, BookmarkCheck, X, Lightbulb, Footprints,
  MessagesSquare, HandHeart, Brain, ArrowUpRight, Copy, Check, Trash2, ChevronDown, ScrollText,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Spinner, btn, textareaCls } from '@/components/ui';
import { bookIndexFrom, makeRefRegex, withRefs, readerHref, type OpenPassage } from '@/lib/scripture';

export interface NoteLink {
  reference: string; book_id: string; book_name: string; chapter: number;
  verse_start: number; verse_end: number; text: string; why: string | null;
}
export interface NotePoint {
  heading: string; verse_start: number; verse_end: number;
  highlight: string; highlight_verse: number | null; teaching: string; more: NoteLink[];
}
export interface NotesContent {
  title: string; big_idea: string | null; background: string | null; points: NotePoint[];
  living_it_out: string[]; questions: string[]; prayer: string | null;
  memory_verse: { verse: number; text: string } | null;
}
export interface ChapterNote {
  id: number; translation: string; book_id: string; chapter: number; notes: NotesContent;
  source: 'ai' | 'outline'; status: 'draft' | 'saved'; personal_note: string | null;
  created_at: string | null; updated_at: string | null; saved_at: string | null;
}

const vv = (a: number, b: number) => (b > a ? `vv. ${a}–${b}` : `v. ${a}`);

export function notesAsText(n: ChapterNote, bookName: string): string {
  const c = n.notes;
  const lines = [`${c.title}`, `${bookName} ${n.chapter} · Fellowship notes`, ''];
  if (c.big_idea) lines.push(`BIG IDEA: ${c.big_idea}`, '');
  if (c.background) lines.push(c.background, '');
  c.points.forEach((p, i) => {
    lines.push(`${i + 1}. ${p.heading} (${vv(p.verse_start, p.verse_end)})`, `   “${p.highlight}”`, `   ${p.teaching}`);
    if (p.more.length) lines.push(`   More: ${p.more.map((m) => m.reference).join('; ')}`);
    lines.push('');
  });
  if (c.living_it_out.length) lines.push('LIVING IT OUT', ...c.living_it_out.map((x) => `• ${x}`), '');
  if (c.questions.length) lines.push('FOR DISCUSSION', ...c.questions.map((x, i) => `${i + 1}. ${x}`), '');
  if (c.prayer) lines.push('PRAYER', c.prayer, '');
  if (c.memory_verse) lines.push(`MEMORY VERSE: ${bookName} ${n.chapter}:${c.memory_verse.verse} — “${c.memory_verse.text}”`);
  return lines.join('\n');
}

/* ---------- the notes themselves (also used on My Lessons) ---------- */
export function NotesView({
  note, bookName, books, onOpenPassage, onJumpToVerse, onRemovePoint,
}: {
  note: ChapterNote;
  bookName: string;
  books: { bookid: string; name: string }[];
  onOpenPassage?: OpenPassage;            // in the reader: open in place
  onJumpToVerse?: (verse: number) => void; // a verse of this chapter
  onRemovePoint?: (index: number) => void; // draft review
}) {
  const c = note.notes;
  const index = useMemo(() => bookIndexFrom(books), [books]);
  const re = useMemo(() => makeRefRegex(index), [index]);
  const rich = (t: string) => withRefs(t, index, re, onOpenPassage, note.translation);
  const [openMore, setOpenMore] = useState<number | null>(null);

  const verseChip = (a: number, b: number) =>
    onJumpToVerse ? (
      <button type="button" onClick={() => onJumpToVerse(a)} className="text-[11px] font-semibold text-gold-deep bg-gold/10 hover:bg-gold/20 rounded-full px-2 py-0.5 transition">{vv(a, b)}</button>
    ) : (
      <a href={readerHref({ book_id: note.book_id, chapter: note.chapter, verse: a }, note.translation)} className="text-[11px] font-semibold text-gold-deep bg-gold/10 hover:bg-gold/20 rounded-full px-2 py-0.5 transition">{vv(a, b)}</a>
    );

  const openLink = (m: NoteLink, className: string, children: React.ReactNode) =>
    onOpenPassage ? (
      <button type="button" onClick={() => onOpenPassage({ book_id: m.book_id, chapter: m.chapter, verse: m.verse_start })} className={className}>{children}</button>
    ) : (
      <a href={readerHref({ book_id: m.book_id, chapter: m.chapter, verse: m.verse_start }, note.translation)} className={className}>{children}</a>
    );

  return (
    <div className="space-y-6">
      {/* title + big idea */}
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-deep">{bookName} {note.chapter} · Fellowship notes</p>
        <h3 className="font-display text-2xl md:text-[1.75rem] text-ink leading-tight mt-1.5">{c.title}</h3>
        {c.big_idea && (
          <div className="mt-4 rounded-2xl bg-gradient-to-br from-ink to-night text-cream px-5 py-4 flex gap-3">
            <Lightbulb className="w-5 h-5 text-gold flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gold">The big idea</p>
              <p className="font-display text-lg leading-snug mt-1">{c.big_idea}</p>
            </div>
          </div>
        )}
        {c.background && (
          <p className="mt-4 text-sm text-ink/65 leading-relaxed border-l-2 border-ink/10 pl-4">
            <span className="font-semibold text-ink/80">Setting the scene. </span>{rich(c.background)}
          </p>
        )}
      </header>

      {/* points */}
      <ol className="space-y-4">
        {c.points.map((p, i) => (
          <li key={`${i}-${p.verse_start}`} className="relative rounded-2xl border border-ink/[0.08] bg-white p-4 md:p-5">
            <div className="flex items-start gap-3">
              <span className="w-8 h-8 rounded-full bg-gold text-night font-display text-base flex items-center justify-center flex-shrink-0">{i + 1}</span>
              <div className="flex-1 min-w-0 pt-1">
                <div className="flex items-start justify-between gap-2">
                  <h4 className="font-semibold text-ink leading-snug text-[15px] md:text-base">{p.heading}</h4>
                  {onRemovePoint && c.points.length > 1 && (
                    <button type="button" onClick={() => onRemovePoint(i)} className="p-1 -mr-1 rounded-md text-ink/30 hover:text-red-600 hover:bg-red-50 transition flex-shrink-0" aria-label={`Remove point ${i + 1}`} title="Remove this point">
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <div className="mt-1">{verseChip(p.verse_start, p.verse_end)}</div>
              </div>
            </div>
            <div className="md:pl-11">
              <div>

                <blockquote className="mt-3 text-[15px] leading-relaxed text-ink/85">
                  <mark className="bg-gold/25 text-ink rounded px-1 py-0.5 box-decoration-clone font-medium">“{p.highlight}”</mark>
                  {p.highlight_verse && <span className="text-xs text-ink/40 ml-1.5">v. {p.highlight_verse}</span>}
                </blockquote>

                <p className="mt-3 text-[15px] text-ink/75 leading-relaxed">{rich(p.teaching)}</p>

                {p.more.length > 0 && (
                  <div className="mt-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-ink/45 mb-2">More on this in Scripture</p>
                    <div className="flex flex-col gap-2">
                      {p.more.map((m, j) => {
                        const key = i * 10 + j;
                        const expanded = openMore === key;
                        return (
                          <div key={m.reference} className="rounded-xl border border-ink/[0.08] bg-cream/60 overflow-hidden">
                            <div className="flex items-stretch">
                              {openLink(m, "flex-1 min-w-0 text-left px-3.5 py-2.5 hover:bg-gold/10 transition group", <>
                                <span className="flex items-center gap-1.5 text-sm font-semibold text-gold-deep">
                                  {m.reference} <ArrowUpRight className="w-3.5 h-3.5 opacity-60 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
                                </span>
                                <span className="block text-[13px] text-ink/60 leading-snug mt-0.5">{m.why || `More of this is found in ${m.book_name} ${m.chapter}.`}</span>
                              </>)}
                              <button type="button" onClick={() => setOpenMore(expanded ? null : key)} aria-expanded={expanded}
                                className="px-3 border-l border-ink/[0.06] text-ink/35 hover:text-ink hover:bg-ink/5 transition" aria-label={`Preview ${m.reference}`}>
                                <ChevronDown className={`w-4 h-4 transition ${expanded ? 'rotate-180' : ''}`} />
                              </button>
                            </div>
                            {expanded && <p className="px-3.5 pb-3 text-sm text-ink/70 italic leading-relaxed">“{m.text}”</p>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>

      {/* living it out + questions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {c.living_it_out.length > 0 && (
          <section className="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-4 md:p-5">
            <h4 className="flex items-center gap-2 text-sm font-semibold text-emerald-800"><Footprints className="w-4 h-4" /> Living it out</h4>
            <ul className="mt-3 space-y-2">
              {c.living_it_out.map((x, i) => (
                <li key={i} className="flex gap-2.5 text-sm text-ink/75 leading-relaxed"><Check className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" /><span>{rich(x)}</span></li>
              ))}
            </ul>
          </section>
        )}
        {c.questions.length > 0 && (
          <section className="rounded-2xl bg-sky-50/70 border border-sky-100 p-4 md:p-5">
            <h4 className="flex items-center gap-2 text-sm font-semibold text-sky-800"><MessagesSquare className="w-4 h-4" /> For fellowship discussion</h4>
            <ol className="mt-3 space-y-2">
              {c.questions.map((x, i) => (
                <li key={i} className="flex gap-2.5 text-sm text-ink/75 leading-relaxed"><span className="font-semibold text-sky-700 w-4 flex-shrink-0">{i + 1}.</span><span>{rich(x)}</span></li>
              ))}
            </ol>
          </section>
        )}
      </div>

      {/* prayer + memory verse */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {c.prayer && (
          <section className="rounded-2xl bg-gold/[0.08] border border-gold/20 p-4 md:p-5">
            <h4 className="flex items-center gap-2 text-sm font-semibold text-gold-deep"><HandHeart className="w-4 h-4" /> Let us pray</h4>
            <p className="mt-2 text-[15px] text-ink/80 italic leading-relaxed">{c.prayer}</p>
          </section>
        )}
        {c.memory_verse && (
          <section className="rounded-2xl border border-ink/[0.08] bg-white p-4 md:p-5">
            <h4 className="flex items-center gap-2 text-sm font-semibold text-ink/80"><Brain className="w-4 h-4 text-gold-deep" /> Memory verse</h4>
            <p className="mt-2 font-display text-lg text-ink leading-snug">“{c.memory_verse.text}”</p>
            <div className="mt-2">{verseChip(c.memory_verse.verse, c.memory_verse.verse)} <span className="text-xs text-ink/45">{bookName} {note.chapter}:{c.memory_verse.verse}</span></div>
          </section>
        )}
      </div>
    </div>
  );
}

/* ---------- panel under the chapter in the reader ---------- */
export default function ChapterNotes({
  translation, bookId, bookName, chapter, books, onJumpToVerse, onOpenPassage,
}: {
  translation: string;
  bookId: string;
  bookName: string;
  chapter: number;
  books: { bookid: string; name: string }[];
  onJumpToVerse: (verse: number) => void;
  onOpenPassage: OpenPassage;
}) {
  const [note, setNote] = useState<ChapterNote | null>(null);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(true);
  const [reflection, setReflection] = useState('');
  const [copied, setCopied] = useState(false);
  const [signedIn, setSignedIn] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (!localStorage.getItem('token')) { setSignedIn(false); setLoading(false); return; }
    api.get(`/api/bible/notes?book=${bookId}&chapter=${chapter}&translation=${translation}`)
      .then((d) => { if (cancelled) return; setNote(d.item); setAiEnabled(d.ai_enabled); setReflection(d.item?.personal_note || ''); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [bookId, chapter, translation]);

  const generate = async (fresh = false) => {
    setWorking(true); setError('');
    try {
      const d = await api.post('/api/bible/notes/generate', { translation, book_id: bookId, chapter, fresh });
      setNote(d.item); setAiEnabled(d.ai_enabled); setOpen(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make notes right now.');
    } finally { setWorking(false); }
  };

  const patch = async (body: Record<string, unknown>) => {
    if (!note) return;
    try { setNote(await api.patch(`/api/bible/notes/${note.id}`, body)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); }
  };

  const remove = async () => {
    if (!note || !confirm('Delete these notes?')) return;
    await api.del(`/api/bible/notes/${note.id}`);
    setNote(null);
  };

  const copy = async () => {
    if (!note) return;
    try { await navigator.clipboard.writeText(notesAsText(note, bookName)); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ }
  };

  const saved = note?.status === 'saved';

  return (
    <section className="mt-8 rounded-3xl border border-ink/[0.08] bg-parchment/60 overflow-hidden" aria-label="Chapter notes">
      {/* bar */}
      <div className="flex flex-wrap items-center gap-3 px-4 md:px-6 py-4 bg-white border-b border-ink/[0.06]">
        <span className="w-10 h-10 rounded-xl bg-gold/12 flex items-center justify-center flex-shrink-0"><NotebookPen className="w-5 h-5 text-gold-deep" strokeWidth={1.7} /></span>
        <div className="flex-1 min-w-[10rem]">
          <h2 className="font-display text-lg text-ink leading-tight">Fellowship notes</h2>
          <p className="text-xs text-ink/50">
            {note ? (saved ? 'Saved to My Lessons' : 'Draft: take out what you don’t need, then save') : `Teaching notes drawn from ${bookName} ${chapter}`}
          </p>
        </div>
        {note && (
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <button onClick={() => patch({ status: saved ? 'draft' : 'saved' })} className={btn(saved ? 'secondary' : 'gold', 'flex-1 sm:flex-none px-4 py-2 text-sm')}>
              {saved ? <><BookmarkCheck className="w-4 h-4" /> Saved</> : <><Bookmark className="w-4 h-4" /> Save notes</>}
            </button>
            <button onClick={copy} className={btn('ghost', 'px-3 py-2')} title="Copy to share with your group" aria-label="Copy notes">
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            </button>
            <button onClick={() => generate(true)} disabled={working} className={btn('ghost', 'px-3 py-2')} title="Write a new version" aria-label="New version">
              <RefreshCw className={`w-4 h-4 ${working ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={() => setOpen((o) => !o)} className={btn('ghost', 'px-3 py-2')} aria-expanded={open} aria-label={open ? 'Hide notes' : 'Show notes'}>
              <ChevronDown className={`w-4 h-4 transition ${open ? 'rotate-180' : ''}`} />
            </button>
          </div>
        )}
      </div>

      <div className="px-4 md:px-6 py-5">
        {error && <p className="mb-4 text-sm border rounded-xl px-4 py-3 bg-red-50 border-red-200 text-red-700">{error}</p>}
        {loading ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : !signedIn ? (
          <div className="text-center py-6">
            <p className="text-sm text-ink/60">Sign in to get fellowship notes for this chapter.</p>
            <Link href="/" className={btn('primary', 'mt-3 px-5 py-2.5')}>Sign in</Link>
          </div>
        ) : !note ? (
          <div className="text-center py-6 max-w-md mx-auto">
            <ScrollText className="w-10 h-10 text-gold/60 mx-auto" strokeWidth={1.3} />
            <p className="font-display text-lg text-ink mt-3">What do we learn from {bookName} {chapter}?</p>
            <p className="text-sm text-ink/55 mt-1.5 leading-relaxed">
              Get notes like a pastor’s: the big idea, the key truths with the words highlighted, where else the Bible speaks about it, questions for your group and a prayer.
            </p>
            <button onClick={() => generate(false)} disabled={working} className={btn('primary', 'mt-5 px-6 py-3')}>
              {working ? <><Spinner className="w-4 h-4 text-cream" /> Studying the chapter…</> : <><WandSparkles className="w-4 h-4" /> Make notes</>}
            </button>
          </div>
        ) : open ? (
          <>
            {working && <p className="mb-4 text-sm text-ink/55 flex items-center gap-2"><Spinner className="w-4 h-4" /> Writing a new version…</p>}
            {note.source === 'outline' && (
              <p className="mb-5 text-xs text-ink/55 bg-white border border-ink/[0.06] rounded-xl px-3.5 py-2.5">
                {aiEnabled
                  ? 'This is a study outline (the writing service was busy). Tap the refresh button for full written notes.'
                  : 'This is a study outline built from the chapter’s sections and cross references. Full written notes switch on when the app’s AI key is set.'}
              </p>
            )}
            <NotesView
              note={note} bookName={bookName} books={books}
              onOpenPassage={onOpenPassage} onJumpToVerse={onJumpToVerse}
              onRemovePoint={saved ? undefined : (i) => patch({ remove_point: i })}
            />

            {/* own reflection */}
            <div className="mt-6 rounded-2xl bg-white border border-ink/[0.08] p-4 md:p-5">
              <label htmlFor="notes-reflection" className="text-sm font-semibold text-ink">My reflection</label>
              <textarea id="notes-reflection" value={reflection} onChange={(e) => setReflection(e.target.value)} rows={3} maxLength={5000}
                placeholder="What is God saying to you through this chapter?" className={`${textareaCls} mt-2`} />
              <div className="flex items-center justify-between mt-3 gap-2">
                <button onClick={remove} className="inline-flex items-center gap-1.5 text-xs text-ink/40 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /> Delete notes</button>
                <button onClick={() => patch({ personal_note: reflection, ...(saved ? {} : { status: 'saved' }) })}
                  disabled={reflection === (note.personal_note || '') && saved} className={btn('primary', 'px-4 py-2 text-sm')}>
                  {saved ? 'Update reflection' : 'Save notes & reflection'}
                </button>
              </div>
            </div>
          </>
        ) : (
          <button onClick={() => setOpen(true)} className="w-full text-left">
            <p className="font-display text-lg text-ink">{note.notes.title}</p>
            {note.notes.big_idea && <p className="text-sm text-ink/60 mt-1">{note.notes.big_idea}</p>}
          </button>
        )}
      </div>
    </section>
  );
}
