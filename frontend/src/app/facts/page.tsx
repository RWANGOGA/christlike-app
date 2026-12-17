'use client';
import { useState, useEffect } from 'react';
import { PageShell, PageHeader, Card, Badge, EmptyState, Chip, inputCls } from '@/components/ui';
import { Lightbulb, BookOpen, ChevronDown, Search, X } from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8002';

interface Fact { id: number; category: string; title: string; content: string; bible_reference?: string }

export default function FactsPage() {
  const [facts, setFacts] = useState<Fact[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);

  useEffect(() => {
    const fetchFacts = async () => {
      try {
        const res = await fetch(`${API_URL}/api/facts`);
        if (res.ok) setFacts((await res.json()).items);
        const id = Number(new URLSearchParams(window.location.search).get('id'));
        if (id) setExpandedId(id);
      } catch (err) { console.error(err); }
      finally { setLoading(false); }
    };
    fetchFacts();
  }, []);

  const categories = Array.from(new Set(facts.map((f) => f.category))).sort();
  const q = query.trim().toLowerCase();
  const shown = facts.filter((f) =>
    (!category || f.category === category) &&
    (!q || f.title.toLowerCase().includes(q) || f.content.toLowerCase().includes(q) || (f.bible_reference || '').toLowerCase().includes(q)));

  return (
    <PageShell width="md">
      <PageHeader
        eyebrow="Deepen Your Faith"
        title="Facts for Faith"
        subtitle="Short, trustworthy answers that deepen your understanding of Scripture and theology."
      />

      {loading ? (
        <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" /></div>
      ) : facts.length === 0 ? (
        <EmptyState icon={Lightbulb} title="Nothing here yet" message="No facts have been published yet. Check back soon." />
      ) : (
        <>
        <div className="relative mb-4">
          <Search className="w-4 h-4 text-ink/35 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search questions, answers, verses…" className={`${inputCls} pl-10 pr-10`} aria-label="Search facts" />
          {query && <button onClick={() => setQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-ink/40 hover:text-ink" aria-label="Clear search"><X className="w-4 h-4" /></button>}
        </div>
        {categories.length > 1 && (
          <div className="flex flex-wrap gap-2 mb-6">
            <Chip label={`All (${facts.length})`} active={!category} onClick={() => setCategory(null)} />
            {categories.map((c) => <Chip key={c} label={c} active={category === c} onClick={() => setCategory(category === c ? null : c)} />)}
          </div>
        )}
        {shown.length === 0 && <p className="text-sm text-ink/50 text-center py-10">Nothing matches your search.</p>}
        <div className="space-y-4">
          {shown.map((fact) => {
            const open = expandedId === fact.id;
            return (
              <Card key={fact.id} className="overflow-hidden">
                <button
                  onClick={() => setExpandedId(open ? null : fact.id)}
                  aria-expanded={open}
                  className="w-full text-left px-5 py-5 flex items-start justify-between gap-4 hover:bg-cream transition"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                      <Badge tone="gold">{fact.category}</Badge>
                      {fact.bible_reference && (
                        <span className="flex items-center gap-1 text-xs text-ink/50">
                          <BookOpen className="w-3 h-3" /> {fact.bible_reference}
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-base md:text-lg text-ink">{fact.title}</h3>
                  </div>
                  <ChevronDown className={`w-5 h-5 text-ink/30 flex-shrink-0 mt-1 transition-transform ${open ? 'rotate-180 text-gold' : ''}`} />
                </button>
                {open && (
                  <div className="px-5 pb-5 pt-0 border-t border-ink/5">
                    <p className="text-ink/70 leading-relaxed whitespace-pre-wrap mt-4">{fact.content}</p>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
        </>
      )}
    </PageShell>
  );
}
