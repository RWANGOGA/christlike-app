'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { PageShell, PageHeader, Card, EmptyState, PageSpinner, btn } from '@/components/ui';
import { Trophy, Flame, BookCheck } from 'lucide-react';

interface Entry { rank: number; username: string; streak_count: number; total_completions: number; is_me: boolean }
interface Me { rank: number | null; total_completions?: number; streak_count?: number; opted_in?: boolean }

const MEDAL = ['🥇', '🥈', '🥉'];
const initials = (n: string) => n.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();

export default function LeaderboardPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);

  const load = async () => {
    const data = await api.get('/api/leaderboard?page_size=50');
    setEntries(data.items);
    setMe(data.me);
  };

  useEffect(() => { load().catch(() => {}).finally(() => setLoading(false)); }, []);

  const join = async () => {
    setJoining(true);
    try { await api.patch('/users/me', { show_on_leaderboard: true }); await load(); } finally { setJoining(false); }
  };

  if (loading) return <PageSpinner />;
  const podium = entries.slice(0, 3);

  return (
    <PageShell width="md">
      <PageHeader eyebrow="Community" title="Leaderboard" subtitle="Encouraging one another to keep going: devotions and plan days completed, then current streak." />

      {me && me.rank === null && (
        <Card className="p-5 mb-6 flex flex-col sm:flex-row items-center gap-4">
          <Trophy className="w-9 h-9 text-gold/60 flex-shrink-0" strokeWidth={1.5} />
          <p className="text-sm text-ink/70 flex-1 text-center sm:text-left">You&apos;re not on the board. Join to share your streak and spur others on. You can leave any time in Settings.</p>
          <button onClick={join} disabled={joining} className={btn('gold', 'px-5 py-2.5')}>{joining ? 'Joining…' : 'Join the leaderboard'}</button>
        </Card>
      )}
      {me && me.rank !== null && (
        <Card className="p-5 mb-6 bg-gradient-to-br from-ink to-night text-cream border-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-gold">Your place</p>
          <div className="flex items-end gap-6 mt-2">
            <span className="font-display text-4xl tabular-nums">#{me.rank}</span>
            <span className="flex items-center gap-1.5 text-sm text-cream/80"><BookCheck className="w-4 h-4 text-gold" /> {me.total_completions} completed</span>
            <span className="flex items-center gap-1.5 text-sm text-cream/80"><Flame className="w-4 h-4 text-gold" /> {me.streak_count}-day streak</span>
          </div>
        </Card>
      )}

      {entries.length === 0 ? (
        <EmptyState icon={Trophy} title="No one on the board yet" message="Be the first: complete a devotion or a reading-plan day." action={<Link href="/plans" className={btn('primary', 'px-5 py-2.5')}>Start a plan</Link>} />
      ) : (
        <>
          {podium.length >= 3 && (
            <div className="grid grid-cols-3 gap-3 mb-6 items-end">
              {[podium[1], podium[0], podium[2]].map((e, i) => (
                <div key={e.username} className={`rounded-2xl border bg-white text-center px-2 ${i === 1 ? 'py-6 border-gold/40 shadow-sm' : 'py-4 border-ink/[0.08]'}`}>
                  <div className="text-2xl">{MEDAL[e.rank - 1]}</div>
                  <div className={`mx-auto mt-2 rounded-full bg-gold/15 text-gold-deep font-semibold flex items-center justify-center ${i === 1 ? 'w-14 h-14 text-lg' : 'w-11 h-11 text-sm'}`}>{initials(e.username)}</div>
                  <p className="text-sm font-medium text-ink mt-2 truncate">{e.username}{e.is_me && ' (you)'}</p>
                  <p className="text-xs text-ink/50">{e.total_completions} done</p>
                </div>
              ))}
            </div>
          )}
          <Card className="divide-y divide-ink/5 overflow-hidden">
            {entries.map((e) => (
              <div key={e.username} className={`p-4 md:px-5 flex items-center gap-4 ${e.is_me ? 'bg-gold/[0.08]' : ''}`}>
                <span className="w-7 text-center font-semibold tabular-nums text-ink/40">{e.rank <= 3 ? MEDAL[e.rank - 1] : e.rank}</span>
                <span className="w-9 h-9 rounded-full bg-ink/5 text-ink/60 text-xs font-semibold flex items-center justify-center flex-shrink-0">{initials(e.username)}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-ink truncate">{e.username}{e.is_me && <span className="text-xs text-gold-deep font-normal"> · you</span>}</p>
                  <p className="text-xs text-ink/50">{e.total_completions} completed</p>
                </div>
                {e.streak_count > 0 && (
                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gold/10" title={`${e.streak_count}-day streak`}>
                    <Flame className="w-3.5 h-3.5 text-gold" fill="currentColor" />
                    <span className="text-xs font-semibold text-ink tabular-nums">{e.streak_count}</span>
                  </div>
                )}
              </div>
            ))}
          </Card>
        </>
      )}
    </PageShell>
  );
}
