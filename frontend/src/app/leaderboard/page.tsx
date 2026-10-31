'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { PageShell, PageHeader, Card, EmptyState } from '@/components/ui';
import { Trophy, Flame } from 'lucide-react';

interface Entry { username: string; streak_count: number; total_completions: number }

const rankCls = (i: number) =>
  i === 0 ? 'text-gold' : i === 1 ? 'text-ink/40' : i === 2 ? 'text-[#B08D57]' : 'text-ink/25';

export default function LeaderboardPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    const fetchData = async () => {
      try {
        await api.get('/users/me');
        const data = await api.get('/api/leaderboard');
        setEntries(data.items);
      } catch {
        router.replace('/');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [router]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-parchment">
        <div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <PageShell width="md">
      <PageHeader eyebrow="Community" title="Leaderboard" subtitle="Believers walking faithfully, together." />

      {entries.length === 0 ? (
        <EmptyState
          icon={Trophy}
          title="No one on the board yet"
          message="Turn on leaderboard sharing in Account Settings to appear here."
        />
      ) : (
        <Card className="divide-y divide-ink/5 overflow-hidden">
          {entries.map((entry, index) => (
            <div key={entry.username} className="p-4 md:px-5 flex items-center justify-between hover:bg-cream transition">
              <div className="flex items-center gap-4">
                <span className={`text-lg font-bold w-6 text-center tabular-nums ${rankCls(index)}`}>{index + 1}</span>
                <div>
                  <p className="font-medium text-ink">{entry.username}</p>
                  <p className="text-xs text-ink/50">{entry.total_completions} completed</p>
                </div>
              </div>
              {entry.streak_count > 0 && (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gold/10">
                  <Flame className="w-3.5 h-3.5 text-gold" fill="currentColor" />
                  <span className="text-xs font-semibold text-ink tabular-nums">{entry.streak_count}</span>
                </div>
              )}
            </div>
          ))}
        </Card>
      )}
    </PageShell>
  );
}
