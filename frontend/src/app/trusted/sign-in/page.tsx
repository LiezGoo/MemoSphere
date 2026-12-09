'use client';

import { ArrowLeft, Mail, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import AuthShell from '@/components/auth-shell';
import { GlassInput, PillButton } from '@/components/glass-ui';
import { ApiError, trustedAccessService } from '@/services/api';

const GOOGLE_CLIENT_ID = (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '').trim();
const GOOGLE_ENABLED = GOOGLE_CLIENT_ID.length > 0 && process.env.NEXT_PUBLIC_BENEFICIARY_GOOGLE_LOGIN_ENABLED === 'true';
declare global {
  interface Window {
    google?: { accounts: { oauth2: { initCodeClient(options: { client_id: string; scope: string; ux_mode: 'popup'; callback(response: { code?: string }): void; error_callback?(): void }): { requestCode(): void } } } };
    __trustedGis?: Promise<void>;
  }
}
function loadGoogleIdentity() {
  if (window.google?.accounts.oauth2.initCodeClient) return Promise.resolve();
  if (window.__trustedGis) return window.__trustedGis;
  window.__trustedGis = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script'); script.src = 'https://accounts.google.com/gsi/client'; script.async = true; script.defer = true;
    script.onload = () => window.google?.accounts.oauth2.initCodeClient ? resolve() : reject(new Error('Google sign-in could not be loaded.'));
    script.onerror = () => reject(new Error('Google sign-in could not be loaded.'));
    document.head.appendChild(script);
  });
  return window.__trustedGis;
}

export default function TrustedSignInPage() {
  const [email, setEmail] = useState(''); const [code, setCode] = useState(''); const [step, setStep] = useState<'email'|'code'>('email');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [countdown, setCountdown] = useState(0);
  useEffect(() => { if (!countdown) return; const id = window.setTimeout(() => setCountdown((n) => n - 1), 1000); return () => window.clearTimeout(id); }, [countdown]);
  const googleClient = useRef<{ requestCode(): void } | null>(null);
  useEffect(() => {
    if (!GOOGLE_ENABLED) return;
    let active = true;
    void loadGoogleIdentity().then(() => {
      if (!active || !window.google?.accounts.oauth2) return;
      googleClient.current = window.google.accounts.oauth2.initCodeClient({ client_id: GOOGLE_CLIENT_ID, scope: 'openid email profile', ux_mode: 'popup', callback: ({ code: authCode }) => { if (!authCode) { setError('Google sign-in could not be verified.'); return; } setBusy(true); void trustedAccessService.google(authCode).then(() => window.location.assign('/trusted')).catch(() => setError('This Google account does not have trusted access.')).finally(() => setBusy(false)); }, error_callback: () => setError('Google sign-in was closed or could not start.') });
    }).catch(() => setError('Google sign-in is temporarily unavailable.'));
    return () => { active = false; };
  }, []);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true);
    try {
      if (step === 'email') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Enter a valid email address.'); return; }
        const result = await trustedAccessService.requestCode(email); setStep('code'); setCountdown(result.data.retryAfterSeconds); setNotice(result.data.message);
      } else {
        await trustedAccessService.verifyCode(email, code); window.location.assign('/trusted');
      }
    } catch (reason) {
      if (reason instanceof ApiError && reason.retryAfterSeconds !== undefined) setCountdown(reason.retryAfterSeconds);
      setError(reason instanceof ApiError ? reason.message : 'Unable to continue right now.');
    }
    finally { setBusy(false); }
  };

  const resend = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await trustedAccessService.requestCode(email);
      setNotice(result.data.message);
      setCountdown(result.data.retryAfterSeconds);
    } catch (reason) {
      if (reason instanceof ApiError) {
        setError(reason.message);
        if (reason.retryAfterSeconds !== undefined) setCountdown(reason.retryAfterSeconds);
      } else setError('Unable to send a new sign-in code right now. Please try again.');
    } finally { setBusy(false); }
  };

  return <AuthShell className="trusted-auth-shell" eyebrow="Trusted access" title="Memories shared with you" description="Sign in to view memories an owner chose to share." footer={<Link href="/"><ArrowLeft size={14}/> MemoSphere home</Link>}>
    <form className="auth-form trusted-signin-form" onSubmit={(event) => void onSubmit(event)} noValidate>
      {step === 'email' ? <label className="form-field"><span>Email address</span><span className="auth-input-wrap"><Mail className="auth-input-icon" size={18} aria-hidden="true"/><GlassInput type="email" autoFocus autoComplete="email" required placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} aria-invalid={!!error}/></span></label>
        : <><p className="trusted-email-note">Enter the 6-digit code sent to <strong>{email}</strong>.</p><label className="form-field"><span>Sign-in code</span><GlassInput autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} aria-invalid={!!error}/></label></>}
      {notice && <p className="trusted-neutral-note" role="status" aria-live="polite">{notice}</p>}
      {error && <p className="field-error" role="alert" tabIndex={-1}>{error}</p>}
      <PillButton className="auth-submit" type="submit" disabled={busy || countdown > 0 || (step === 'code' && code.length !== 6)} aria-busy={busy}>{busy && <span className="auth-spinner" aria-hidden="true"/>}{busy ? 'Please wait…' : countdown > 0 && step === 'email' ? `Try again in ${countdown}s` : step === 'email' ? 'Send sign-in code' : 'Continue'}</PillButton>
      {step === 'code' && <div className="trusted-signin-secondary"><button type="button" className="text-button" disabled={busy || countdown > 0} onClick={() => void resend()}>{countdown ? `Resend code in ${countdown}s` : 'Resend code'}</button><button type="button" className="text-button" disabled={busy} onClick={() => { setStep('email'); setCode(''); setError(''); setNotice(''); }}>Change email</button></div>}
      {step === 'email' && GOOGLE_ENABLED && <><div className="trusted-divider"><span>or</span></div><button className="trusted-google-button" type="button" disabled={busy} onClick={() => googleClient.current?.requestCode()}>Continue with Google</button></>}
      <p className="trusted-privacy-note"><ShieldCheck size={14}/> Read-only access is limited to released memories.</p>
    </form>
  </AuthShell>;
}
