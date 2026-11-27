'use client';

import { ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import AuthShell from '@/components/auth-shell';
import { GlassInput, PillButton } from '@/components/glass-ui';
import { authService, ApiError } from '@/services/api';

const meetsRules = (p: string) => p.length >= 8 && p.length <= 128 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p);
export default function ResetPasswordPage() {
  const [token, setToken] = useState(''); const [state, setState] = useState<'checking'|'form'|'invalid'|'success'>('checking');
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState(''); const [visible, setVisible] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { let active = true; const hashToken = new URLSearchParams(window.location.hash.slice(1)).get('token'); const queryToken = new URLSearchParams(window.location.search).get('token'); const found = hashToken || queryToken || ''; window.history.replaceState({}, '', '/reset-password'); if (!found) { setState('invalid'); return; } setToken(found); void authService.validateResetToken(found).then((r) => { if (active) setState(r.data.valid ? 'form' : 'invalid'); }).catch(() => { if (active) setState('invalid'); }); return () => { active = false; }; }, []);
  useEffect(() => { if (state !== 'success') return; const id = window.setTimeout(() => window.location.assign('/login?passwordReset=1'), 3000); return () => window.clearTimeout(id); }, [state]);
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setError(''); if (!meetsRules(password)) { setError('Use 8–128 characters with an uppercase letter, lowercase letter, and number.'); return; } if (password !== confirm) { setError('Passwords do not match.'); return; } setBusy(true); try { await authService.resetPassword(token, password); setState('success'); } catch (e) { setError(e instanceof ApiError ? e.message : 'Unable to update your password.'); } finally { setBusy(false); } };
  const strength = Math.min(3, Math.ceil(password.length / 4));
  return <AuthShell eyebrow="Account security" title={state === 'success' ? 'Password updated' : 'Reset your password'} description={state === 'success' ? 'Your password has been changed. You can now sign in.' : 'Choose a new password for your MemoSphere account.'} footer={<Link href="/login"><ArrowRight size={14}/> Back to sign in</Link>}>
    {state === 'checking' && <p role="status" aria-live="polite"><span className="auth-spinner" aria-hidden="true"/> Checking your reset link…</p>}
    {state === 'invalid' && <div role="alert"><p>This reset link is invalid or expired. Request a new link to continue.</p><Link className="button button-primary" href="/forgot-password">Request a new link</Link></div>}
    {state === 'success' && <div role="status" aria-live="polite"><p>Redirecting to sign in in 3 seconds.</p><Link className="button button-primary" href="/login?passwordReset=1">Sign in</Link></div>}
    {state === 'form' && <form className="auth-form" onSubmit={(e) => void submit(e)} noValidate>
      <label className="form-field password-field"><span>New password</span><div className="password-field-wrap"><span className="auth-input-wrap"><LockKeyhole className="auth-input-icon" size={18}/><GlassInput type={visible ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="reset-rules"/></span><button type="button" className="password-toggle" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible((v) => !v)}>{visible ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div><span className="auth-password-meta"><span className="auth-strength" role="meter" aria-label="Password strength" aria-valuemin={0} aria-valuemax={3} aria-valuenow={strength}>{[1,2,3].map((n)=><i key={n} className={strength >= n ? 'is-filled' : ''}/>)}</span><small id="reset-rules" className="field-help">8–128 characters, uppercase, lowercase, and a number.</small></span></label>
      <label className="form-field password-field"><span>Confirm password</span><div className="password-field-wrap"><span className="auth-input-wrap"><LockKeyhole className="auth-input-icon" size={18}/><GlassInput type={visible ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={!!confirm && password !== confirm}/></span><button type="button" className="password-toggle" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible((v) => !v)}>{visible ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div>{confirm && <small className={password === confirm ? 'field-help' : 'field-error'} aria-live="polite">{password === confirm ? 'Passwords match.' : 'Passwords do not match.'}</small>}</label>
      {error && <p role="alert" className="field-error" tabIndex={-1}>{error}</p>}
      <PillButton className="auth-submit" type="submit" disabled={busy} aria-busy={busy}>{busy && <span className="auth-spinner" aria-hidden="true"/>}{busy ? 'Updating…' : 'Update password'}</PillButton>
    </form>}
  </AuthShell>;
}
