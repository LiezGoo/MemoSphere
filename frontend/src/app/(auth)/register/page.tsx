'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import AuthShell from '@/components/auth-shell';
import { GlassInput, PillButton } from '@/components/glass-ui';
import Notice from '@/components/notice';
import { authService, ApiError } from '@/services/api';

const registerSchema = z.object({ fullName: z.string().min(2, 'Tell us your name.'), email: z.string().email('Enter a valid email address.'), password: z.string().min(8, 'Use at least 8 characters.'), confirmPassword: z.string(), terms: z.literal(true, { error: 'Please accept the terms to continue.' }) }).refine((data) => data.password === data.confirmPassword, { message: 'Passwords do not match.', path: ['confirmPassword'] });
type RegisterValues = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const [showPassword, setShowPassword] = useState(false);
  const { register, handleSubmit, setError, watch, formState: { errors, isSubmitting } } = useForm<RegisterValues>({ resolver: zodResolver(registerSchema) });
  const password = watch('password') ?? '';
  const strength = Math.min(3, Math.ceil(password.length / 4));
  const onSubmit = async (values: RegisterValues) => { try { await authService.register(values); window.location.assign('/login?registered=1'); } catch (error) { setError('root', { message: error instanceof ApiError ? error.message : 'Unable to create the account right now.' }); } };

  return (
    <AuthShell
      eyebrow="Begin with intention"
      title="Create your personal space."
      description="Start preserving your memories, thoughts, and stories with MemoSphere."
      footer={
        <>
          Already have an account? <Link href="/login">Log in <ArrowRight size={14} /></Link>
        </>
      }
    >
      <form className="auth-form register-form" onSubmit={handleSubmit(onSubmit)} noValidate>
        <label className="form-field">
          <span>Full name</span>
          <span className="auth-input-wrap"><UserRound className="auth-input-icon" size={18} aria-hidden="true" /><GlassInput placeholder="Your name" autoComplete="name" aria-invalid={!!errors.fullName} aria-describedby={errors.fullName ? 'register-name-error' : undefined} {...register('fullName')} /></span>
          {errors.fullName && <small id="register-name-error" className="field-error">{errors.fullName.message}</small>}
        </label>

        <label className="form-field">
          <span>Email address</span>
          <span className="auth-input-wrap"><Mail className="auth-input-icon" size={18} aria-hidden="true" /><GlassInput type="email" placeholder="you@example.com" autoComplete="email" aria-invalid={!!errors.email} aria-describedby={errors.email ? 'register-email-error' : undefined} {...register('email')} /></span>
          {errors.email && <small id="register-email-error" className="field-error">{errors.email.message}</small>}
        </label>

        <label className="form-field password-field">
          <span>Password</span>
          <div className="password-field-wrap">
            <span className="auth-input-wrap"><LockKeyhole className="auth-input-icon" size={18} aria-hidden="true" /><GlassInput
              type={showPassword ? 'text' : 'password'}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? 'register-password-error register-password-hint' : 'register-password-hint'}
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
          {errors.password && <small id="register-password-error" className="field-error">{errors.password.message}</small>}
          <span className="auth-password-meta"><span className="auth-strength" role="meter" aria-label="Password length indicator" aria-valuemin={0} aria-valuemax={3} aria-valuenow={strength}>{[1, 2, 3].map((segment) => <i key={segment} className={strength >= segment ? 'is-filled' : ''} />)}</span><small id="register-password-hint" className="field-help">Use a mix of letters, numbers, and symbols.</small></span>
        </label>

        <label className="form-field password-field">
          <span>Confirm password</span>
          <div className="password-field-wrap">
            <span className="auth-input-wrap"><LockKeyhole className="auth-input-icon" size={18} aria-hidden="true" /><GlassInput
              type={showPassword ? 'text' : 'password'}
              placeholder="Repeat your password"
              autoComplete="new-password"
              aria-invalid={!!errors.confirmPassword}
              aria-describedby={errors.confirmPassword ? 'register-confirm-error' : undefined}
              {...register('confirmPassword')}
            /></span>
            {errors.confirmPassword && <small id="register-confirm-error" className="field-error">{errors.confirmPassword.message}</small>}
          </div>
        </label>

        <label className="check-label terms-label">
          <input type="checkbox" {...register('terms')} />
          <span>
            I agree to the <button type="button" className="inline-link">Terms</button> and <button type="button" className="inline-link">Privacy Policy</button>.
          </span>
        </label>
        {errors.terms && <small className="field-error terms-error">{errors.terms.message}</small>}
        {errors.root && <Notice tone="error" className="auth-server-error">{errors.root.message}</Notice>}

        <PillButton className="auth-submit" type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>
          {isSubmitting && <span className="auth-spinner" aria-hidden="true" />}
          {isSubmitting ? 'Creating…' : 'Create my MemoSphere'}
          {!isSubmitting && <ArrowRight size={17} />}
        </PillButton>
      </form>
    </AuthShell>
  );
}
