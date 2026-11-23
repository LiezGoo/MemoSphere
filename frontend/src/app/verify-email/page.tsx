'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import AuthShell from '@/components/auth-shell';
import { legacyVerificationService, ApiError } from '@/services/api';

export default function VerifyEmailPage() {
  const [message, setMessage] = useState('Verifying…');
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    const purpose = params.get('purpose');
    if (!token) { setMessage('This link is invalid or expired.'); return; }
    if (purpose === 'invitation') {
      window.location.replace(`/beneficiary-portal/invitation?token=${encodeURIComponent(token)}`);
      return;
    }
    if (purpose === 'verifier') {
      window.location.replace(`/beneficiary-portal/verifier?token=${encodeURIComponent(token)}`);
      return;
    }
    const verify = purpose === 'release'
      ? legacyVerificationService.verifyRelease(token)
      : legacyVerificationService.verifyInvitation(token, purpose === 'decline' ? 'decline' : 'verify');
    verify.then(() => setMessage(purpose === 'decline' ? 'Invitation declined.' : 'Verified successfully.'))
      .catch((reason) => setMessage(reason instanceof ApiError ? reason.message : 'This link is invalid or expired.'));
  }, []);
  return <AuthShell eyebrow="Email verification" title="MemoSphere" description="" footer={<Link href="/login">Log in</Link>}><p className="auth-verification-status" role="status">{message}</p></AuthShell>;
}
