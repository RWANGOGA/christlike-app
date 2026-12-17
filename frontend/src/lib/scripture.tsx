/* Bible references inside text ("Romans 8:28", "1 John 4:9-10", "Psalm 23")
   become tappable links that open the passage. */
import React from 'react';

export interface PassageTarget { book_id: string; chapter: number; verse?: number | null }
export type OpenPassage = (p: PassageTarget) => void;

const ALIASES: Record<string, string> = { psalm: 'PSA', 'song of songs': 'SNG', songs: 'SNG', revelations: 'REV' };

export function bookIndexFrom(books: { bookid: string; name: string }[]): Record<string, string> {
  const idx: Record<string, string> = { ...ALIASES };
  for (const b of books) idx[b.name.toLowerCase()] = b.bookid;
  return idx;
}

export const readerHref = (p: PassageTarget, translation?: string) =>
  `/bible?book=${p.book_id}&chapter=${p.chapter}${p.verse ? `&verse=${p.verse}` : ''}${translation ? `&translation=${translation}` : ''}`;

export function makeRefRegex(index: Record<string, string>): RegExp | null {
  const names = Object.keys(index).sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return names.length ? new RegExp(`\\b(${names.join('|')})\\.?\\s+(\\d{1,3})(?::(\\d{1,3})(?:\\s*[-–]\\s*(\\d{1,3}))?)?\\b`, 'gi') : null;
}

/** Render text with references turned into buttons (onOpen) or links. */
export function withRefs(
  text: string,
  index: Record<string, string>,
  re: RegExp | null,
  onOpen?: OpenPassage,
  translation?: string,
): React.ReactNode[] {
  if (!re) return [text];
  const out: React.ReactNode[] = [];
  let pos = 0;
  for (const m of text.matchAll(re)) {
    const id = index[m[1].toLowerCase()];
    if (!id) continue;
    const target: PassageTarget = { book_id: id, chapter: Number(m[2]), verse: m[3] ? Number(m[3]) : null };
    if (m.index! > pos) out.push(text.slice(pos, m.index));
    const cls = 'font-medium text-gold-deep underline decoration-gold/50 underline-offset-2 hover:decoration-2';
    out.push(
      onOpen ? (
        <button key={`r${m.index}`} type="button" onClick={() => onOpen(target)} className={cls}>{m[0]}</button>
      ) : (
        <a key={`r${m.index}`} href={readerHref(target, translation)} className={cls}>{m[0]}</a>
      ),
    );
    pos = m.index! + m[0].length;
  }
  if (pos < text.length) out.push(text.slice(pos));
  return out;
}
