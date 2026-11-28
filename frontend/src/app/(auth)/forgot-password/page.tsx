'use client';

import { ArrowLeft, Mail } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import AuthShell from '@/components/auth-shell';
import { GlassInput, PillButton } from '@/components/glass-ui';
import { authService } from '@/services/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => { if (!seconds) return; const timer = window.setTimeout(() => setSeconds((s) => s - 1), 1000); return () => window.clearTimeout(timer); }, [seconds]);
  const send = async () => { setBusy(true); setError(''); try { await authService.forgotPassword(email); setSent(true); setSeconds(60); } catch { setError('We could not process the request right now. Check your connection and try again.'); } finally { setBusy(false); } };
  const submit = async (event: React.FormEvent) => { event.preventDefault(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Enter a valid email address.'); return; } await send(); };
  return <AuthShell eyebrow="Account recovery" title="Forgot your password?" description="Enter your email and we’ll send a reset link if an account exists." footer={<Link href="/login"><ArrowLeft size={14} /> Back to sign in</Link>}>
    <form className="auth-form" onSubmit={(e) => void submit(e)} noValidate>
      <label className="form-field"><span>Email address</span><span className="auth-input-wrap"><Mail className="auth-input-icon" size={18} aria-hidden="true"/><GlassInput type="email" required autoFocus autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!error}/></span></label>
      {error && <p role="alert" className="field-error">{error}</p>}
      {sent && <div role="status" aria-live="polite"><p>If an account exists for that email, we&apos;ve sent a link. It expires in 30 minutes.</p><p className="field-help">Check your spam folder too.</p><button type="button" className="text-button" disabled={seconds > 0 || busy} onClick={() => void send()}>{seconds ? `Resend in ${seconds}s` : 'Resend'}</button></div>}
      <PillButton className="auth-submit" type="submit" disabled={busy || (sent && seconds > 0)} aria-busy={busy}>{busy && <span className="auth-spinner" aria-hidden="true"/>}{busy ? 'Sending…' : sent ? 'Send another link' : 'Send reset link'}</PillButton>
    </form>
  </AuthShell>;
}
