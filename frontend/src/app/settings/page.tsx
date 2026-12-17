'use client';
import { useState, useEffect } from 'react';
import { api } from '@/lib/api';
import { PageShell, PageHeader, Card, Field, Alert, btn, inputCls, PageSpinner } from '@/components/ui';
import { User, Lock, Bell, Smartphone, Trophy, Clock } from 'lucide-react';
import { pushSupported, needsHomeScreenOnIOS, enablePush, disablePush, currentSubscription, browserTimezone } from '@/lib/push';

interface Prefs {
  notify_prayer: boolean; notify_chat: boolean; notify_content: boolean;
  daily_reminder_time: string | null; timezone: string;
  push_available: boolean; vapid_public_key: string | null; push_devices: number;
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-start justify-between gap-4 py-3 cursor-pointer">
      <span>
        <span className="block text-sm font-medium text-ink">{label}</span>
        {hint && <span className="block text-xs text-ink/50 mt-0.5">{hint}</span>}
      </span>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
        className={`relative w-11 h-6 rounded-full transition flex-shrink-0 ${checked ? 'bg-gold' : 'bg-ink/15'}`}>
        <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </button>
    </label>
  );
}

function Section({ id, icon: Icon, title, children }: { id?: string; icon: React.ElementType; title: string; children: React.ReactNode }) {
  return (
    <Card className="p-6 mb-6 scroll-mt-20" >
      <div id={id} className="flex items-center gap-2 mb-5">
        <Icon className="w-5 h-5 text-gold-deep" />
        <h2 className="font-display text-lg text-ink">{title}</h2>
      </div>
      {children}
    </Card>
  );
}

export default function SettingsPage() {
  const [user, setUser] = useState<{ username: string; email: string; faith_journey_stage?: string; show_on_leaderboard?: boolean } | null>(null);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [stage, setStage] = useState('');
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [pushOn, setPushOn] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [reminder, setReminder] = useState('');

  useEffect(() => {
    api.get('/users/me').then((u) => {
      setUser(u); setUsername(u.username); setEmail(u.email); setStage(u.faith_journey_stage || '');
    }).catch(() => {});
    api.get('/api/notifications/preferences').then((p: Prefs) => { setPrefs(p); setReminder(p.daily_reminder_time || ''); }).catch(() => {});
    currentSubscription().then((s) => setPushOn(!!s)).catch(() => {});
  }, []);

  useEffect(() => {
    if (user && window.location.hash) document.querySelector(window.location.hash)?.scrollIntoView({ behavior: 'smooth' });
  }, [user]);

  const flash = (msg: string) => { setError(''); setMessage(msg); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const fail = (err: unknown, fallback = 'Update failed') => { setMessage(''); setError(err instanceof Error ? err.message : fallback); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  const handleProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const u = await api.patch('/users/me', { username: username.trim(), email, faith_journey_stage: stage });
      setUser(u);
      flash('Profile updated.');
    } catch (err) { fail(err); }
  };

  const handlePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd !== confirmPwd) { fail(new Error('The new passwords do not match.')); return; }
    try {
      await api.patch('/users/me', { current_password: currentPwd, new_password: newPwd });
      flash('Password changed.');
      setCurrentPwd(''); setNewPwd(''); setConfirmPwd('');
    } catch (err) { fail(err); }
  };

  const setLeaderboard = async (v: boolean) => {
    try {
      const u = await api.patch('/users/me', { show_on_leaderboard: v });
      setUser(u);
    } catch (err) { fail(err); }
  };

  const savePrefs = async (patch: Partial<Prefs> & { timezone?: string }) => {
    try {
      const p = await api.patch('/api/notifications/preferences', patch);
      setPrefs(p);
      return p as Prefs;
    } catch (err) { fail(err); return null; }
  };

  const togglePush = async (on: boolean) => {
    if (!prefs?.vapid_public_key) return;
    setPushBusy(true);
    try {
      if (on) {
        await enablePush(prefs.vapid_public_key);
        setPushOn(true);
        flash('Notifications are on for this device.');
      } else {
        await disablePush();
        setPushOn(false);
      }
      const p = await api.get('/api/notifications/preferences'); setPrefs(p);
    } catch (err) { fail(err, 'Could not change notifications on this device.'); }
    finally { setPushBusy(false); }
  };

  const saveReminder = async (value: string) => {
    setReminder(value);
    const p = await savePrefs({ daily_reminder_time: value, timezone: browserTimezone() });
    if (p) flash(value ? `Daily reminder set for ${value}.` : 'Daily reminder turned off.');
  };

  if (!user) return <PageSpinner />;

  const supported = typeof window !== 'undefined' && pushSupported();
  const iosHint = typeof window !== 'undefined' && needsHomeScreenOnIOS();

  return (
    <PageShell width="md">
      <PageHeader eyebrow="Your Account" title="Settings" subtitle="Your profile, notifications and security." />

      <div className="space-y-4 mb-6">
        {message && <Alert tone="green">{message}</Alert>}
        {error && <Alert tone="red">{error}</Alert>}
      </div>

      <Section icon={User} title="Profile">
        <form onSubmit={handleProfile} className="space-y-4">
          <Field label="Display name" required hint="This is how you appear in chat, on the prayer wall and on the leaderboard.">
            <input required minLength={2} maxLength={40} value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Email" required>
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Faith journey stage">
            <select value={stage} onChange={(e) => setStage(e.target.value)} className={inputCls}>
              <option value="">Select a stage…</option>
              <option value="Seeker">Seeker</option>
              <option value="New Believer">New Believer</option>
              <option value="Growing">Growing</option>
              <option value="Mature">Mature</option>
            </select>
          </Field>
          <button type="submit" className={btn('primary', 'px-5 py-2.5')}>Save profile</button>
        </form>
      </Section>

      <Section id="notifications" icon={Bell} title="Notifications">
        {!prefs ? <p className="text-sm text-ink/50">Loading…</p> : (
          <>
            <div className="rounded-xl bg-cream border border-ink/[0.06] p-4 mb-4">
              <div className="flex items-start gap-3">
                <Smartphone className="w-5 h-5 text-gold-deep mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-medium text-ink">Phone & browser notifications</p>
                  {!prefs.push_available ? (
                    <p className="text-xs text-ink/55 mt-1">Push notifications aren&apos;t set up on the server yet. You&apos;ll still see everything under the bell.</p>
                  ) : iosHint ? (
                    <p className="text-xs text-ink/55 mt-1">On iPhone: tap Share → <b>Add to Home Screen</b>, open CHRIST-LIKE from your home screen, then turn this on.</p>
                  ) : !supported ? (
                    <p className="text-xs text-ink/55 mt-1">This browser doesn&apos;t support notifications.</p>
                  ) : (
                    <p className="text-xs text-ink/55 mt-1">{pushOn ? 'On for this device.' : 'Get a ping when someone prays for you or replies to you.'} {prefs.push_devices > 0 && `${prefs.push_devices} device${prefs.push_devices === 1 ? '' : 's'} signed up.`}</p>
                  )}
                </div>
                {prefs.push_available && supported && !iosHint && (
                  <div className="flex flex-col items-end gap-2">
                    <button onClick={() => togglePush(!pushOn)} disabled={pushBusy} className={btn(pushOn ? 'secondary' : 'gold', 'px-4 py-2 text-xs')}>
                      {pushBusy ? '…' : pushOn ? 'Turn off' : 'Turn on'}
                    </button>
                    {pushOn && <button onClick={() => api.post('/api/push/test', {}).then(() => flash('Test sent. Check your notifications.')).catch((e) => fail(e))} className="text-xs text-ink/50 hover:text-ink underline">Send a test</button>}
                  </div>
                )}
              </div>
            </div>

            <div className="divide-y divide-ink/5">
              <Toggle label="Prayer" hint="Someone prayed for you, or a prayer you prayed for was answered." checked={prefs.notify_prayer} onChange={(v) => savePrefs({ notify_prayer: v })} />
              <Toggle label="Chat replies" hint="Someone replied to your message in Community Chat." checked={prefs.notify_chat} onChange={(v) => savePrefs({ notify_chat: v })} />
              <Toggle label="Your posts & plans" hint="Your testimony or song was approved; you finished a reading plan." checked={prefs.notify_content} onChange={(v) => savePrefs({ notify_content: v })} />
            </div>

            <div className="mt-5 pt-5 border-t border-ink/5">
              <div className="flex items-center gap-2 mb-2"><Clock className="w-4 h-4 text-ink/50" /><p className="text-sm font-medium text-ink">Daily reminder</p></div>
              <p className="text-xs text-ink/50 mb-3">A gentle nudge to read, sent only if you haven&apos;t been in the app yet that day. Time zone: {prefs.timezone}.</p>
              <div className="flex flex-wrap gap-2">
                {['06:00', '07:00', '12:30', '20:00', '21:30'].map((t) => (
                  <button key={t} onClick={() => saveReminder(t)} aria-pressed={reminder === t}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition ${reminder === t ? 'bg-ink text-cream border-ink' : 'bg-white border-ink/10 text-ink/60 hover:border-ink/25'}`}>{t}</button>
                ))}
                <input type="time" value={reminder} onChange={(e) => e.target.value && saveReminder(e.target.value)} className="px-3 py-1 rounded-full border border-ink/10 text-xs" aria-label="Custom reminder time" />
                {reminder && <button onClick={() => saveReminder('')} className="px-3 py-1.5 text-xs text-ink/50 hover:text-red-600">Turn off</button>}
              </div>
              {reminder && !pushOn && prefs.push_available && <p className="text-xs text-gold-deep mt-2">Turn on phone & browser notifications above to receive it.</p>}
            </div>
          </>
        )}
      </Section>

      <Section icon={Trophy} title="Community">
        <Toggle label="Show me on the leaderboard" hint="Your display name, streak and completed readings become visible to other members." checked={!!user.show_on_leaderboard} onChange={setLeaderboard} />
      </Section>

      <Section icon={Lock} title="Change password">
        <form onSubmit={handlePassword} className="space-y-4">
          <Field label="Current password" required>
            <input required type="password" autoComplete="current-password" value={currentPwd} onChange={(e) => setCurrentPwd(e.target.value)} className={inputCls} />
          </Field>
          <Field label="New password" required hint="At least 8 characters.">
            <input required type="password" minLength={8} autoComplete="new-password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Confirm new password" required>
            <input required type="password" minLength={8} autoComplete="new-password" value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} className={inputCls} />
          </Field>
          <button type="submit" className={btn('primary', 'px-5 py-2.5')}>Update password</button>
        </form>
      </Section>
    </PageShell>
  );
}
