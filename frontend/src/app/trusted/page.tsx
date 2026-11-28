'use client';

import { ArrowLeft, BookOpen, CalendarDays, LogOut, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, trustedAccessService, type TrustedEntry, type TrustedPolicy } from '@/services/api';

type Reading = Awaited<ReturnType<typeof trustedAccessService.entry>>;
const emotionLabel = (emotion: string | null) => emotion ? emotion.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'Not labeled';

export default function TrustedAccessPage() {
  const [policies, setPolicies] = useState<TrustedPolicy[]>([]); const [entries, setEntries] = useState<TrustedEntry[]>([]);
  const [email, setEmail] = useState(''); const [selected, setSelected] = useState<TrustedPolicy | null>(null); const [reading, setReading] = useState<Reading | null>(null);
  const [busy, setBusy] = useState(true); const [error, setError] = useState(''); const [timedOut, setTimedOut] = useState(false);
  const load = useCallback(async () => { setBusy(true); setError(''); try { const [me, list] = await Promise.all([trustedAccessService.me(), trustedAccessService.policies()]); setEmail(me.data.email); setPolicies(list); setTimedOut(false); } catch (reason) { if (reason instanceof ApiError && reason.status === 401) { setTimedOut(true); } else setError('Shared memories could not be loaded. Try again.'); } finally { setBusy(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  const openPolicy = async (policy: TrustedPolicy) => { setSelected(policy); setReading(null); setBusy(true); setError(''); try { const result = await trustedAccessService.entries(policy.id); setEntries(result.entries); } catch (reason) { if (reason instanceof ApiError && reason.status === 401) setTimedOut(true); else setError('This policy is no longer available.'); } finally { setBusy(false); } };
  const openEntry = async (entry: TrustedEntry) => { if (!selected) return; setBusy(true); setError(''); try { setReading(await trustedAccessService.entry(selected.id, entry.id)); } catch (reason) { if (reason instanceof ApiError && reason.status === 401) setTimedOut(true); else setError('This memory is no longer available.'); } finally { setBusy(false); } };
  const signOut = async () => { try { await trustedAccessService.logout(); } finally { window.location.assign('/trusted/sign-in'); } };

  if (timedOut) return <main className="trusted-page"><section className="trusted-panel"><ShieldCheck size={30}/><h1>Your session ended</h1><p>Your secure session timed out. Sign in again to continue.</p><Link className="trusted-primary" href="/trusted/sign-in">Sign in again</Link></section></main>;

  return <main className="trusted-page">
    <header className="trusted-header"><Link href="/" className="trusted-brand"><span className="portal-brand-mark"><ShieldCheck size={21}/></span><span>MemoSphere<small>Trusted access</small></span></Link><div className="trusted-header-actions"><span>{email}</span><button type="button" onClick={() => void signOut()}><LogOut size={16}/> Sign out</button></div></header>
    <section className="trusted-content">
      {selected && <button className="trusted-back" type="button" onClick={() => { setSelected(null); setReading(null); setEntries([]); }}><ArrowLeft size={16}/> All shared policies</button>}
      {selected && <div className="trusted-banner">You&apos;re viewing memories <strong>{selected.ownerName}</strong> chose to share with you.</div>}
      {error && <p className="trusted-error" role="alert">{error}</p>}
      {busy && <p className="trusted-loading" role="status" aria-live="polite">Loading trusted memories…</p>}
      {!selected && !busy && <><p className="eyebrow">Trusted access</p><h1>Shared with you</h1><p className="trusted-intro">Only memories released by their owner are available to read here.</p>{policies.length ? <div className="trusted-policy-list">{policies.map((policy) => <article className="trusted-policy-card" key={policy.id}><div><p className="eyebrow">{policy.ownerName}</p><h2>{policy.name}</h2><span className={`trusted-status ${policy.status.toLowerCase()}`}>{policy.status === 'RELEASED' ? 'Released' : 'Waiting for release'}</span></div>{policy.status === 'RELEASED' && <button className="trusted-primary" type="button" onClick={() => void openPolicy(policy)}>Open memories <BookOpen size={16}/></button>}</article>)}</div> : <div className="trusted-empty"><BookOpen size={26}/><h2>No shared policies are available yet</h2><p>When an owner releases a policy to your email, it will appear here.</p></div>}</>}
      {selected && !reading && !busy && <><p className="eyebrow">{selected.ownerName}</p><h1>{selected.name}</h1><p className="trusted-intro">Choose a memory to read.</p>{entries.length ? <div className="trusted-entry-list">{entries.map((entry) => <button type="button" className="trusted-entry-row" key={entry.id} onClick={() => void openEntry(entry)}><span className="trusted-entry-icon"><BookOpen size={17}/></span><span className="trusted-entry-main"><strong>{entry.title}</strong><span>{entry.preview}</span><small>{entry.category} · {emotionLabel(entry.emotion)}</small></span><time><CalendarDays size={14}/>{new Date(entry.entryDate).toLocaleDateString()}</time></button>)}</div> : <div className="trusted-empty"><BookOpen size={25}/><h2>No released memories in this policy</h2></div>}</>}
      {reading && !busy && <article className="trusted-reading"><button type="button" className="trusted-back" onClick={() => setReading(null)}><ArrowLeft size={16}/> Back to memories</button><p className="eyebrow">{reading.entry.category} · {emotionLabel(reading.entry.emotion)}</p><h1>{reading.entry.title}</h1><time>{new Date(reading.entry.entryDate).toLocaleDateString()}</time><div className="trusted-reading-content">{reading.entry.content}</div>{reading.entry.photos.length > 0 && <div className="trusted-photos">{reading.entry.photos.map((photo) => <img key={photo.id} src={photo.fullUrl} alt={photo.altText ?? 'Shared memory photo'} loading="lazy" />)}</div>}{reading.videos.length > 0 && <section className="trusted-videos"><h2>Videos</h2>{reading.videos.map((video) => <a key={video.id} href={video.url} target="_blank" rel="noreferrer">{video.title} <span>Open on YouTube</span></a>)}</section>}</article>}
      <footer className="trusted-footer"><ShieldCheck size={15}/> Read-only access · No edits or downloads</footer>
    </section>
  </main>;
}
