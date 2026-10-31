'use client';
import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { PageShell, PageHeader, Card, EmptyState } from '@/components/ui';
import { Play, Mic } from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8002';

const getYouTubeId = (url: string) => {
  const match = url.match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
  return match && match[2].length === 11 ? match[2] : null;
};
const getVimeoId = (url: string) => url.match(/vimeo\.com\/(?:video\/)?(\d+)/)?.[1] ?? null;

interface Sermon {
  id: number; title: string; speaker_name: string; bible_passage: string;
  description: string; video_url: string; video_source?: string;
}

export default function SeriesPage() {
  const params = useParams();
  const seriesId = params.id as string;
  const [sermons, setSermons] = useState<Sermon[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<Sermon | null>(null);

  useEffect(() => {
    const fetchSermons = async () => {
      try {
        const res = await fetch(`${API_URL}/api/sermon-series/${seriesId}/sermons`);
        if (res.ok) {
          const data: Sermon[] = await res.json();
          setSermons(data);
          if (data.length > 0) setActive(data[0]);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchSermons();
  }, [seriesId]);

  const renderPlayer = (v: Sermon) => {
    if (v.video_source === 'cloudinary' || /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(v.video_url)) {
      return <video key={v.id} className="w-full h-full" src={v.video_url} controls preload="metadata" />;
    }
    const yt = getYouTubeId(v.video_url);
    if (yt) {
      return (
        <iframe className="w-full h-full" src={`https://www.youtube.com/embed/${yt}`} title={v.title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
      );
    }
    const vimeo = getVimeoId(v.video_url);
    if (vimeo) {
      return <iframe className="w-full h-full" src={`https://player.vimeo.com/video/${vimeo}`} title={v.title} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />;
    }
    return <div className="flex items-center justify-center h-full text-cream/50 p-4 text-center">This message isn’t available to stream yet.</div>;
  };

  return (
    <PageShell width="xl">
      <PageHeader
        back={{ href: '/sermons', label: 'Back to Series' }}
        eyebrow="Series Messages"
        title="Watch & Listen"
        subtitle="Play a message from the playlist."
      />

      {loading ? (
        <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" /></div>
      ) : sermons.length === 0 ? (
        <EmptyState icon={Mic} title="Nothing here yet" message="No sermons have been added to this series yet." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Player */}
          <div className="lg:col-span-2">
            {active && (
              <Card className="overflow-hidden">
                <div className="aspect-video bg-night">{renderPlayer(active)}</div>
                <div className="p-5 md:p-6">
                  <h2 className="font-display text-lg md:text-xl text-ink mb-2">{active.title}</h2>
                  <p className="text-sm text-gold-deep mb-4">{active.speaker_name} • {active.bible_passage}</p>
                  <p className="text-ink/65 leading-relaxed text-sm md:text-base">{active.description}</p>
                </div>
              </Card>
            )}
          </div>

          {/* Playlist */}
          <Card className="overflow-hidden h-fit lg:sticky lg:top-12">
            <div className="p-4 border-b border-ink/5 bg-cream">
              <h3 className="font-semibold text-ink text-xs uppercase tracking-wider">Playlist</h3>
            </div>
            <ul className="divide-y divide-ink/5 max-h-[520px] overflow-y-auto">
              {sermons.map((s) => {
                const isActive = active?.id === s.id;
                return (
                  <li key={s.id}>
                    <button
                      onClick={() => setActive(s)}
                      className={`w-full text-left p-4 flex gap-3 transition hover:bg-cream ${isActive ? 'bg-gold/10 border-l-4 border-gold' : 'border-l-4 border-transparent'}`}
                    >
                      <div className="w-8 h-8 rounded-lg bg-ink/5 flex items-center justify-center flex-shrink-0">
                        <Play className="w-3 h-3 text-ink/50" fill="currentColor" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-ink line-clamp-2">{s.title}</p>
                        <p className="text-xs text-ink/50 mt-1">{s.speaker_name}</p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      )}
    </PageShell>
  );
}
