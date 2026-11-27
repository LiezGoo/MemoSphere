'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import AuthShell from '@/components/auth-shell';
import { authService, ApiError } from '@/services/api';
import { GlassInput, PillButton } from '@/components/glass-ui';
import Notice from '@/components/notice';

const loginSchema = z.object({ email: z.string().email('Enter a valid email address.'), password: z.string().min(8, 'Password must be at least 8 characters.'), remember: z.boolean().optional() });
type LoginValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [passwordReset, setPasswordReset] = useState(false);
  useEffect(() => { const query = new URLSearchParams(window.location.search); setRegistered(query.get('registered') === '1'); setPasswordReset(query.get('passwordReset') === '1'); }, []);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { remember: true } });
  const onSubmit = async (values: LoginValues) => { try { await authService.login(values); window.location.assign('/dashboard'); } catch (error) { setError('root', { message: error instanceof ApiError ? error.message : 'Unable to sign in right now.' }); } };

  return (
    <AuthShell
      eyebrow="Welcome back"
      title="Welcome back."
      description="Return to the memories and stories that matter to you."
      footer={
        <>
          Don&apos;t have an account? <Link href="/register">Create one <ArrowRight size={14} /></Link>
        </>
      }
    >
      <form className="auth-form" onSubmit={handleSubmit(onSubmit)} noValidate>
        {registered && <Notice tone="success">Account created. You can now sign in.</Notice>}
        {passwordReset && <Notice tone="success">Your password was updated. Sign in with your new password.</Notice>}

        <label className="form-field">
          <span>Email address</span>
          <span className="auth-input-wrap"><Mail className="auth-input-icon" size={18} aria-hidden="true" /><GlassInput type="email" placeholder="you@example.com" autoComplete="email" aria-invalid={!!errors.email} aria-describedby={errors.email ? 'login-email-error' : undefined} {...register('email')} /></span>
          {errors.email && <small id="login-email-error" className="field-error">{errors.email.message}</small>}
        </label>

        <label className="form-field password-field">
          <span>Password</span>
          <div className="password-field-wrap">
            <span className="auth-input-wrap"><LockKeyhole className="auth-input-icon" size={18} aria-hidden="true" /><GlassInput
              type={showPassword ? 'text' : 'password'}
              placeholder="Enter your password"
              autoComplete="current-password"
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? 'login-password-error' : undefined}
              {...register('password')}
            /></span>
            <button
              type="button"
              className="password-toggle"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          {errors.password && <small id="login-password-error" className="field-error">{errors.password.message}</small>}
        </label>

        <div className="auth-options">
          <label className="check-label">
            <input type="checkbox" {...register('remember')} />
            <span>Remember me</span>
          </label>
          <Link href="/forgot-password" className="text-button">Forgot password?</Link>
        </div>

        {errors.root && <Notice tone="error" className="auth-server-error">{errors.root.message}</Notice>}

        <PillButton className="auth-submit" type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>
          {isSubmitting && <span className="auth-spinner" aria-hidden="true" />}
          {isSubmitting ? 'Signing in…' : 'Continue to MemoSphere'}
          {!isSubmitting && <ArrowRight size={17} />}
        </PillButton>
      </form>
    </AuthShell>
  );
}
