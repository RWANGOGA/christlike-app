'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Field, Alert, btn, inputCls } from '@/components/ui';
import { Lock, CheckCircle, ArrowLeft } from 'lucide-react';

export default function ResetPasswordPage() {
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();

  useEffect(() => {
    const urlToken = new URLSearchParams(window.location.search).get('token');
    if (urlToken) setToken(urlToken);
    else setError('Invalid or missing reset token.');
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) return setError('Passwords do not match.');
    if (newPassword.length < 6) return setError('Password must be at least 6 characters.');
    setLoading(true);
    try {
      await api.post('/auth/reset-password', { token, new_password: newPassword });
      setSuccess(true);
      setTimeout(() => router.push('/?modal=login'), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset password. The link may have expired.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-parchment px-4 py-20">
      <div className="bg-white p-8 md:p-10 rounded-2xl border border-ink/8 shadow-sm w-full max-w-md">
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-gold/12 flex items-center justify-center mx-auto mb-4">
            {success ? <CheckCircle className="w-7 h-7 text-emerald-600" /> : <Lock className="w-7 h-7 text-gold-deep" />}
          </div>
          <h1 className="font-display text-2xl text-ink mb-2">
            {success ? 'Password reset' : error && !token ? 'Invalid link' : 'Create new password'}
          </h1>
          <p className="text-sm text-ink/55">
            {success
              ? 'Your password has been updated. Redirecting you to sign in…'
              : error && !token
              ? error
              : 'Enter your new password below.'}
          </p>
        </div>

        {success || (error && !token) ? (
          <div className="text-center">
            <Link href="/" className={btn('primary', 'w-full px-6 py-3')}>
              <ArrowLeft className="w-4 h-4" /> Back to home
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <Field label="New password" required>
              <input required type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="••••••••" className={inputCls} />
            </Field>
            <Field label="Confirm password" required>
              <input required type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="••••••••" className={inputCls} />
            </Field>
            {error && <Alert tone="red">{error}</Alert>}
            <button type="submit" disabled={loading} className={btn('primary', 'w-full px-6 py-3')}>
              {loading ? 'Updating…' : 'Reset Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
