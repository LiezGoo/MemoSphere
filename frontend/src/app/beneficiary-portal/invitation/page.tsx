'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import AuthShell from '@/components/auth-shell';
import { trustedAccessService } from '@/services/api';

export default function BeneficiaryInvitationPage() {
  const [state, setState] = useState<'loading'|'verified'|'invalid'>('loading');
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) { setState('invalid'); return; }
    void trustedAccessService.verifyInvitation(token).then(() => setState('verified')).catch(() => setState('invalid'));
  }, []);
  return <AuthShell className="trusted-auth-shell" eyebrow="Trusted invitation" title={state === 'verified' ? 'Invitation verified' : state === 'loading' ? 'Checking invitation…' : 'Invitation unavailable'} description={state === 'verified' ? 'Your email is verified. Sign in to view policies shared with you when they are released.' : state === 'loading' ? 'Please wait while we check your secure invitation link.' : 'This invitation link is invalid, expired, or already used.'} footer={<Link href="/trusted/sign-in">Continue to trusted access</Link>}>
    {state === 'loading' && <p role="status" aria-live="polite">Verifying your invitation…</p>}
    {state === 'verified' && <div className="trusted-invitation-result" role="status" aria-live="polite"><p>Your invitation link verified your email. It does not grant access before the owner releases a policy.</p><Link className="trusted-primary" href="/trusted/sign-in">Sign in to trusted access</Link></div>}
    {state === 'invalid' && <p role="alert" className="field-error">Ask the owner to send a new invitation link.</p>}
  </AuthShell>;
}
