'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { filesService } from '@/services/api';

export default function GoogleDriveCallbackPage() {
  const [error, setError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const state = params.get('state') ?? '';
    const code = params.get('code');
    const providerError = params.get('error');
    window.history.replaceState(window.history.state, '', '/google-drive/callback');

    if (!state || (!code && !providerError) || (code && providerError)) {
      setError('Google returned an incomplete authorization response. Return to Files and reconnect.');
      return;
    }

    void filesService.completeDriveAuthorization({
      state,
      ...(code ? { code } : {}),
      ...(providerError ? { error: providerError } : {}),
    }).then((result) => {
      window.location.replace(`/files?googleDrive=${result}`);
    }).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : 'Google Drive could not be connected. Return to Files and try again.');
    });
  }, []);

  return <main className="auth-page"><section className="auth-card" aria-live="polite">
    <h1>{error ? 'Google Drive connection failed' : 'Finishing Google Drive connection'}</h1>
    <p>{error || 'Verifying your MemoSphere session and securely saving your Google Drive connection…'}</p>
    {error && <Link className="auth-submit" href="/files">Return to Files</Link>}
  </section></main>;
}
