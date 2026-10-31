'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { PageShell, PageHeader, Card, EmptyState } from '@/components/ui';
import { Mic, Play } from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8002';

interface Series { id: number; title: string; speaker_name: string; description: string }

export default function SermonsPage() {
  const [series, setSeries] = useState<Series[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchSeries = async () => {
      try {
        const res = await fetch(`${API_URL}/api/sermon-series`);
        if (res.ok) setSeries((await res.json()).items);
      } catch (err) {
        console.error('Failed to fetch', err);
      } finally {
        setLoading(false);
      }
    };
    fetchSeries();
  }, []);

  return (
    <PageShell width="xl">
      <PageHeader eyebrow="Teaching" title="Sermon Series" subtitle="Sit under teaching that goes deep, not just wide." />

      {loading ? (
        <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" /></div>
      ) : series.length === 0 ? (
        <EmptyState icon={Mic} title="No series yet" message="No sermon series have been published yet. Check back soon." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {series.map((s) => (
            <Link key={s.id} href={`/sermons/${s.id}`} prefetch={false} className="group block">
              <Card className="overflow-hidden h-full hover:shadow-md transition">
                <div className="h-44 bg-gradient-to-br from-ink to-night relative flex items-center justify-center">
                  <Mic className="w-12 h-12 text-gold/30" strokeWidth={1} />
                  <div className="absolute inset-0 flex items-center justify-center bg-night/0 group-hover:bg-night/40 transition">
                    <div className="w-14 h-14 rounded-full bg-gold flex items-center justify-center opacity-0 group-hover:opacity-100 transition scale-75 group-hover:scale-100">
                      <Play className="w-6 h-6 text-night ml-1" fill="currentColor" />
                    </div>
                  </div>
                </div>
                <div className="p-5">
                  <h3 className="font-display text-lg text-ink mb-1 line-clamp-2">{s.title}</h3>
                  <p className="text-sm text-gold-deep mb-3">{s.speaker_name}</p>
                  <p className="text-sm text-ink/55 line-clamp-3 leading-relaxed">{s.description}</p>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </PageShell>
  );
}
