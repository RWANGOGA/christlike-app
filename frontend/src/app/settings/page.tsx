'use client';
import { useState, useEffect } from 'react';
import { api } from '@/lib/api';
import { PageShell, PageHeader, Card, Field, Alert, btn, inputCls } from '@/components/ui';
import { User, Lock } from 'lucide-react';

export default function SettingsPage() {
  const [user, setUser] = useState<any>(null);
  const [email, setEmail] = useState('');
  const [stage, setStage] = useState('');
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const u = await api.get('/users/me');
        setUser(u); setEmail(u.email); setStage(u.faith_journey_stage || '');
      } catch { /* handled by api redirect */ }
    };
    load();
  }, []);

  const flash = (msg: string) => { setError(''); setMessage(msg); };

  const handleProfile = async (e: React.FormEvent) => {
    e.preventDefault(); setMessage(''); setError('');
    try {
      await api.patch('/users/me', { email, faith_journey_stage: stage });
      flash('Profile updated successfully.');
    } catch (err) { setMessage(''); setError(err instanceof Error ? err.message : 'Update failed'); }
  };

  const handlePassword = async (e: React.FormEvent) => {
    e.preventDefault(); setMessage(''); setError('');
    try {
      await api.patch('/users/me', { current_password: currentPwd, new_password: newPwd });
      flash('Password changed successfully.');
      setCurrentPwd(''); setNewPwd('');
    } catch (err) { setMessage(''); setError(err instanceof Error ? err.message : 'Update failed'); }
  };

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-parchment">
        <div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <PageShell width="md">
      <PageHeader eyebrow="Your Account" title="Settings" subtitle="Manage your profile and keep your account secure." />

      <div className="space-y-4 mb-6">
        {message && <Alert tone="green">{message}</Alert>}
        {error && <Alert tone="red">{error}</Alert>}
      </div>

      <Card className="p-6 mb-6">
        <div className="flex items-center gap-2 mb-5">
          <User className="w-5 h-5 text-gold-deep" />
          <h2 className="font-display text-lg text-ink">Profile information</h2>
        </div>
        <form onSubmit={handleProfile} className="space-y-4">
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
          <button type="submit" className={btn('primary', 'px-5 py-2.5')}>Save Profile</button>
        </form>
      </Card>

      <Card className="p-6">
        <div className="flex items-center gap-2 mb-5">
          <Lock className="w-5 h-5 text-gold-deep" />
          <h2 className="font-display text-lg text-ink">Change password</h2>
        </div>
        <form onSubmit={handlePassword} className="space-y-4">
          <Field label="Current password" required>
            <input required type="password" value={currentPwd} onChange={(e) => setCurrentPwd(e.target.value)} className={inputCls} />
          </Field>
          <Field label="New password" required hint="At least 6 characters.">
            <input required type="password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} className={inputCls} />
          </Field>
          <button type="submit" className={btn('primary', 'px-5 py-2.5')}>Update Password</button>
        </form>
      </Card>
    </PageShell>
  );
}
