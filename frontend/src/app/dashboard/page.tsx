'use client';
/* Home: what to do today (devotion, plan reading, prayer list), streak and
   week, verse of the day, continue reading, plans and community pulse. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import {
  BookOpen, Sun, Heart, Flame, CalendarCheck, ArrowRight, Check, Copy, MessageCircle,
  Highlighter, GraduationCap, Bell, Quote,
} from 'lucide-react';
import { PageShell, Card, PageSpinner, btn } from '@/components/ui';

interface PlanDay { day: number; label: string; readings: { book_id: string; book_name: string; chapter: number }[] }
interface Dash {
  user: { username: string; streak: number; longest_streak: number; active_today: boolean; is_admin: boolean };
  week: { date: string; active: boolean }[];
  verse_of_the_day: { reference: string; text: string; book_id: string; chapter: number; verse: number; translation: string } | null;
  devotion: { id: number; title: string; bible_reference: string; author: string; read: boolean; excerpt: string } | null;
  continue_reading: { translation: string; book_id: string; book_name: string; chapter: number } | null;
  plans: { plan_id: string; title: string; total_days: number; days_done: number; percent: number; next_day: PlanDay | null }[];
  prayer: { my_open: number; my_answered: number; list_count: number; list_due_today: number };
  counts: { lessons_kept: number; highlights: number; unread_notifications: number };
  community: { online_now: number; new_prayers_today: number };
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

const planReaderHref = (planId: string, day: PlanDay) => {
  const first = day.readings[0];
  return `/bible?book=${first.book_id}&chapter=${first.chapter}&plan=${planId}&day=${day.day}`;
};

function TodayItem({ done, icon: Icon, title, detail, href, cta }: { done: boolean; icon: React.ElementType; title: string; detail: string; href: string; cta: string }) {
  return (
    <Link href={href} prefetch={false} className="group flex items-center gap-4 px-5 py-4 hover:bg-parchment/70 transition">
      <span className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 border-2 transition ${done ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-ink/15 text-ink/45 group-hover:border-gold'}`}>
        {done ? <Check className="w-5 h-5" strokeWidth={2.5} /> : <Icon className="w-[18px] h-[18px]" strokeWidth={1.75} />}
      </span>
      <span className="flex-1 min-w-0">
        <span className={`block text-sm font-semibold ${done ? 'text-ink/50 line-through decoration-ink/25' : 'text-ink'}`}>{title}</span>
        <span className="block text-xs text-ink/50 truncate mt-0.5">{detail}</span>
      </span>
      <span className={`hidden sm:inline-flex items-center gap-1 text-xs font-medium ${done ? 'text-ink/35' : 'text-gold-deep'}`}>
        {done ? 'Done' : cta} {!done && <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />}
      </span>
    </Link>
  );
}

export default function Dashboard() {
  const router = useRouter();
  const [d, setD] = useState<Dash | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.get('/api/dashboard')
      .then((data: Dash) => { if (!cancelled) setD(data); })
      .catch(() => { if (!cancelled) router.replace('/'); });
    return () => { cancelled = true; };
  }, [router]);

  if (!d) return <PageSpinner />;

  const plan = d.plans[0];
  const today = [
    d.devotion && { done: d.devotion.read, icon: Sun, title: "Today's devotion", detail: `${d.devotion.title} · ${d.devotion.bible_reference}`, href: `/devotions?id=${d.devotion.id}`, cta: 'Read' },
    plan
      ? { done: !plan.next_day, icon: CalendarCheck, title: plan.next_day ? `${plan.title}, day ${plan.next_day.day}` : `${plan.title} complete`, detail: plan.next_day ? plan.next_day.label : 'You finished this plan 🎉', href: plan.next_day ? planReaderHref(plan.plan_id, plan.next_day) : `/plans/${plan.plan_id}`, cta: 'Read' }
      : { done: false, icon: CalendarCheck, title: 'Start a reading plan', detail: 'Gospels in 30 days, Psalms, the whole Bible…', href: '/plans', cta: 'Choose' },
    d.prayer.list_count > 0
      ? { done: d.prayer.list_due_today === 0, icon: Heart, title: 'Pray for your list', detail: d.prayer.list_due_today ? `${d.prayer.list_due_today} of ${d.prayer.list_count} still waiting for your prayer today` : `You prayed for all ${d.prayer.list_count} today`, href: '/prayer?tab=list', cta: 'Pray' }
      : { done: false, icon: Heart, title: 'Pray for someone', detail: `${d.community.new_prayers_today} new ${d.community.new_prayers_today === 1 ? 'request' : 'requests'} on the Prayer Wall today`, href: '/prayer', cta: 'Pray' },
  ].filter(Boolean) as { done: boolean; icon: React.ElementType; title: string; detail: string; href: string; cta: string }[];
  const doneCount = today.filter((t) => t.done).length;
  const weekday = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString([], { weekday: 'narrow' });

  const copyVerse = async () => {
    if (!d.verse_of_the_day) return;
    try {
      await navigator.clipboard.writeText(`“${d.verse_of_the_day.text}” (${d.verse_of_the_day.reference}, BSB)`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked */ }
  };

  return (
    <PageShell width="lg">
      {/* greeting */}
      <header className="mb-6 md:mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[13px] font-medium text-gold-deep">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 className="font-display text-3xl md:text-4xl text-ink mt-1">{greeting()}, {d.user.username}</h1>
          <p className="text-ink/55 mt-1.5">{doneCount === today.length ? 'Everything for today is done. Rest in His presence.' : `${doneCount} of ${today.length} done today. Come as you are.`}</p>
        </div>
        {d.counts.unread_notifications > 0 && (
          <Link href="/notifications" className="inline-flex items-center gap-2 self-start sm:self-auto px-3.5 py-2 rounded-full bg-gold/12 text-gold-deep text-sm font-medium hover:bg-gold/20 transition">
            <Bell className="w-4 h-4" /> {d.counts.unread_notifications} new {d.counts.unread_notifications === 1 ? 'notification' : 'notifications'}
          </Link>
        )}
      </header>

      {/* verse of the day */}
      {d.verse_of_the_day && (
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-ink via-night to-night text-cream px-6 md:px-10 py-8 md:py-10 mb-6">
          <Quote className="absolute -top-2 right-6 w-28 h-28 text-gold/10" strokeWidth={1} />
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold mb-4">Verse of the day</p>
          <blockquote className="font-serif text-xl md:text-2xl leading-relaxed max-w-3xl relative">“{d.verse_of_the_day.text}”</blockquote>
          <div className="flex flex-wrap items-center gap-3 mt-5">
            <Link
              href={`/bible?book=${d.verse_of_the_day.book_id}&chapter=${d.verse_of_the_day.chapter}&verse=${d.verse_of_the_day.verse}`}
              className="text-sm font-medium text-gold hover:text-cream transition"
            >
              {d.verse_of_the_day.reference} →
            </Link>
            <button onClick={copyVerse} className="inline-flex items-center gap-1.5 text-xs text-cream/60 hover:text-cream px-2.5 py-1 rounded-full border border-cream/15">
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 md:gap-6">
        {/* today checklist */}
        <Card className="lg:col-span-2 overflow-hidden">
          <div className="flex items-center justify-between px-5 pt-5 pb-3">
            <h2 className="font-display text-lg text-ink">Today</h2>
            <div className="flex items-center gap-2">
              <div className="w-24 h-1.5 rounded-full bg-ink/8 overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${(doneCount / Math.max(1, today.length)) * 100}%` }} />
              </div>
              <span className="text-xs text-ink/45 tabular-nums">{doneCount}/{today.length}</span>
            </div>
          </div>
          <div className="divide-y divide-ink/5 border-t border-ink/5">
            {today.map((t) => <TodayItem key={t.title} {...t} />)}
          </div>
        </Card>

        {/* streak */}
        <Card className="p-5 flex flex-col">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-ink/50">Current streak</p>
              <p className="font-display text-4xl text-ink mt-1 tabular-nums">{d.user.streak}<span className="text-base text-ink/45 ml-1.5">{d.user.streak === 1 ? 'day' : 'days'}</span></p>
            </div>
            <span className={`w-11 h-11 rounded-2xl flex items-center justify-center ${d.user.streak ? 'bg-gold/15 text-gold-deep' : 'bg-ink/5 text-ink/30'}`}>
              <Flame className="w-6 h-6" fill={d.user.streak ? 'currentColor' : 'none'} />
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1.5 mt-5">
            {d.week.map((day, i) => (
              <div key={day.date} className="flex flex-col items-center gap-1.5">
                <span className={`w-full aspect-square rounded-lg flex items-center justify-center ${day.active ? 'bg-gold text-night' : i === 6 ? 'border-2 border-dashed border-gold/40' : 'bg-ink/[0.05]'}`}>
                  {day.active && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                </span>
                <span className={`text-[10px] ${i === 6 ? 'font-semibold text-ink' : 'text-ink/40'}`}>{weekday(day.date)}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-ink/45 mt-4">
            {d.user.active_today ? 'Today counts. ' : 'Read, pray or finish a devotion to keep it going. '}
            Longest: {d.user.longest_streak} {d.user.longest_streak === 1 ? 'day' : 'days'}
          </p>
        </Card>

        {/* continue reading */}
        <Card className="p-5">
          <div className="flex items-center gap-2 text-ink/50 text-xs font-medium mb-3"><BookOpen className="w-4 h-4" /> Continue reading</div>
          {d.continue_reading ? (
            <>
              <p className="font-display text-2xl text-ink">{d.continue_reading.book_name} {d.continue_reading.chapter}</p>
              <p className="text-xs text-ink/45 mt-1">{d.continue_reading.translation}</p>
              <Link href={`/bible?book=${d.continue_reading.book_id}&chapter=${d.continue_reading.chapter}&translation=${d.continue_reading.translation}`} className={btn('primary', 'mt-4 px-4 py-2')}>
                Open <ArrowRight className="w-4 h-4" />
              </Link>
            </>
          ) : (
            <>
              <p className="text-sm text-ink/60">Start with the Gospel of John: the story of Jesus, told so that you may believe.</p>
              <Link href="/bible?book=JHN&chapter=1" className={btn('primary', 'mt-4 px-4 py-2')}>Read John 1</Link>
            </>
          )}
        </Card>

        {/* plans */}
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-ink/50 text-xs font-medium"><CalendarCheck className="w-4 h-4" /> Reading plans</div>
            <Link href="/plans" className="text-xs font-medium text-gold-deep hover:underline">{d.plans.length ? 'All plans' : 'Browse plans'}</Link>
          </div>
          {d.plans.length ? (
            <div className="space-y-4">
              {d.plans.slice(0, 3).map((p) => (
                <Link key={p.plan_id} href={`/plans/${p.plan_id}`} className="block group">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-ink group-hover:text-gold-deep transition">{p.title}</p>
                    <span className="text-xs text-ink/45 tabular-nums">{p.days_done}/{p.total_days} days</span>
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-ink/[0.06] overflow-hidden">
                    <div className="h-full rounded-full bg-gradient-to-r from-gold to-gold-deep transition-all" style={{ width: `${Math.max(2, p.percent)}%` }} />
                  </div>
                  {p.next_day && <p className="text-xs text-ink/50 mt-1.5">Next: day {p.next_day.day} · {p.next_day.label}</p>}
                </Link>
              ))}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <p className="text-sm text-ink/60 flex-1">A plan gives you a small, clear reading each day and tracks your progress. Most people start with the Gospels in 30 days.</p>
              <Link href="/plans" className={btn('gold', 'px-4 py-2 flex-shrink-0')}>Choose a plan</Link>
            </div>
          )}
        </Card>

        {/* prayer */}
        <Card className="p-5">
          <div className="flex items-center gap-2 text-ink/50 text-xs font-medium mb-3"><Heart className="w-4 h-4" /> Prayer</div>
          <div className="grid grid-cols-2 gap-3">
            <Link href="/prayer?tab=mine" className="rounded-xl bg-parchment px-3 py-3 hover:bg-gold/10 transition">
              <p className="font-display text-2xl text-ink tabular-nums">{d.prayer.my_open}</p>
              <p className="text-[11px] text-ink/50">your open requests</p>
            </Link>
            <Link href="/prayer?tab=answered" className="rounded-xl bg-parchment px-3 py-3 hover:bg-gold/10 transition">
              <p className="font-display text-2xl text-ink tabular-nums">{d.prayer.my_answered}</p>
              <p className="text-[11px] text-ink/50">answered 🙌</p>
            </Link>
          </div>
          <Link href="/prayer" className={btn('secondary', 'w-full mt-3 px-4 py-2')}>Open the Prayer Wall</Link>
        </Card>

        {/* community + library */}
        <Card className="p-5 lg:col-span-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { href: '/chat', icon: MessageCircle, value: d.community.online_now, label: 'online in chat' },
              { href: '/highlights', icon: Highlighter, value: d.counts.highlights, label: 'highlights' },
              { href: '/lessons', icon: GraduationCap, value: d.counts.lessons_kept, label: 'lessons kept' },
              { href: '/prayer', icon: Heart, value: d.community.new_prayers_today, label: 'new prayers today' },
            ].map((s) => {
              const Icon = s.icon;
              return (
                <Link key={s.href} href={s.href} className="group rounded-xl border border-ink/[0.06] px-3 py-3 hover:border-gold/40 hover:bg-parchment/60 transition">
                  <Icon className="w-4 h-4 text-ink/40 group-hover:text-gold-deep transition" />
                  <p className="font-display text-xl text-ink mt-2 tabular-nums">{s.value}</p>
                  <p className="text-[11px] text-ink/50">{s.label}</p>
                </Link>
              );
            })}
          </div>
        </Card>
      </div>
    </PageShell>
  );
}
