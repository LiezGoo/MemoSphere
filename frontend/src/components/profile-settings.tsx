'use client';

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { ApiError, profileService, type Profile } from '@/services/api';
import { useAuth } from '@/components/auth-provider';
import { Camera, Check, RotateCcw, UserRound } from 'lucide-react';
import ConfirmDialog from '@/components/confirm-dialog';
import { PageLoadingState } from '@/components/loading-states';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000';

export default function ProfileSettings() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [preferences, setPreferences] = useState<Profile['notificationPreferences']>({ countdown: true, reminder: false, revision_ready: true, system: true });
  const [avatarPreview, setAvatarPreview] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const value = await profileService.get();
      setProfile(value); setDisplayName(value.fullName); setBio(value.bio ?? ''); setTimezone(value.timezone);
      setPreferences(value.notificationPreferences);
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : 'Unable to load your profile.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadProfile(); }, [loadProfile]);
  useEffect(() => () => { if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview); }, [avatarPreview]);

  const isDirty = Boolean(profile && (displayName !== profile.fullName || bio !== (profile.bio ?? '') || timezone !== profile.timezone || JSON.stringify(preferences) !== JSON.stringify(profile.notificationPreferences) || Boolean(avatarFile)));
  useEffect(() => {
    if (!isDirty) return;
    const warnBeforeLeave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warnBeforeLeave);
    return () => window.removeEventListener('beforeunload', warnBeforeLeave);
  }, [isDirty]);

  const cancelChanges = () => {
    if (!profile) return;
    setDisplayName(profile.fullName); setBio(profile.bio ?? ''); setTimezone(profile.timezone);
    setPreferences(profile.notificationPreferences); setAvatarFile(null); setAvatarPreview(''); setError(''); setMessage('');
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    try {
      const updated = await profileService.update({ displayName, bio, timezone, notificationPreferences: preferences });
      setProfile(updated); setMessage('Profile settings saved.'); window.dispatchEvent(new Event('memosphere:profile-updated'));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : 'Unable to save profile settings.'); }
    finally { setSaving(false); }
  };
  const selectAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setError('Choose an image that is 2 MB or smaller.'); return; }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setError('Choose a PNG, JPG, or WebP image.'); return; }
    if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(file); setAvatarPreview(URL.createObjectURL(file)); setError('');
  };
  const uploadAvatar = async () => {
    if (!avatarFile) return;
    setSaving(true); setError(''); setMessage('');
    try { const updated = await profileService.uploadAvatar(avatarFile); setProfile((current) => current ? { ...current, avatarUrl: updated.avatarUrl } : current); setAvatarFile(null); setAvatarPreview(''); setMessage('Avatar updated.'); window.dispatchEvent(new Event('memosphere:profile-updated')); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : 'Unable to upload avatar.'); }
    finally { setSaving(false); }
  };
  const savePreferences = async () => {
    setSaving(true); setError(''); setMessage('');
    try {
      const updated = await profileService.update({ notificationPreferences: preferences });
      setProfile(updated); setPreferences(updated.notificationPreferences); setMessage('Notification preferences saved.');
      window.dispatchEvent(new Event('memosphere:profile-updated'));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : 'Unable to save notification preferences.'); }
    finally { setSaving(false); }
  };
  const changePassword = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    try { const result = await profileService.changePassword({ currentPassword, newPassword }); setMessage(result.data.message); setCurrentPassword(''); setNewPassword(''); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : 'Unable to change password.'); }
    finally { setSaving(false); }
  };
  const deleteAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (confirmation !== 'DELETE MY ACCOUNT') return;
    setConfirmDelete(true);
  };
  const confirmAccountDeletion = async () => {
    setSaving(true); setError('');
    try { await profileService.deleteAccount({ confirmation: 'DELETE MY ACCOUNT', currentPassword: deletePassword }); window.location.assign('/login'); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : 'Unable to delete this account.'); setSaving(false); }
  };

  if (loading) return <PageLoadingState message="Preparing your profile..." variant="section" />;
  if (!profile) return <div className="panel error-state"><h2>Profile unavailable</h2><p>{error}</p><button className="button button-secondary" type="button" onClick={() => void loadProfile()}>Retry</button></div>;
  const preferenceLabels: [keyof Profile['notificationPreferences'], string, string][] = [
    ['countdown', 'Countdown reflections', 'Configuration and milestone reminders for your personal countdown.'],
    ['reminder', 'Diary reminders', 'A gentle daily prompt to capture a thought.'],
    ['revision_ready', 'Writing mode updates', 'A note when a writing mode preview has finished.'],
    ['system', 'Product updates', 'Helpful updates about your MemoSphere space.'],
  ];

  return <div className="profile-page">
    <div className="section-heading profile-heading"><div><p className="eyebrow">Your account</p><h1>Profile settings</h1><p className="section-description">Manage your personal details and notification preferences.</p></div></div>
    {error && <p className="profile-toast profile-toast-error" role="alert">{error}</p>}{message && <p className="profile-toast" role="status">{message}</p>}
    <section className="panel profile-overview" aria-label="Profile overview">
      <div className="profile-overview-avatar">{profile.avatarUrl || avatarPreview ? <img src={avatarPreview || `${API_BASE}${profile.avatarUrl}`} alt="Profile" /> : <span>{profile.fullName.trim().slice(0, 1).toUpperCase() || <UserRound size={30} />}</span>}</div>
      <div className="profile-overview-copy"><p className="eyebrow">Profile overview</p><h2>{profile.fullName}</h2><p>{profile.email}</p><span className="profile-account-status"><i />{(user?.accountStatus ?? 'ACTIVE').toLowerCase()}</span></div>
      <div className="profile-overview-actions"><label className="profile-file-button"><Camera size={15} />{avatarFile ? 'Choose another' : 'Change avatar'}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={selectAvatar} aria-label="Change profile avatar" /></label><small>PNG, JPG or WebP - up to 2 MB</small>{avatarFile && <div className="profile-avatar-actions"><button className="button button-primary" type="button" disabled={saving} onClick={() => void uploadAvatar()}>{saving ? 'Uploading...' : 'Upload image'}</button><button className="button button-secondary" type="button" disabled={saving} onClick={() => { setAvatarFile(null); setAvatarPreview(''); }}>Cancel</button></div>}</div>
    </section>
    <form className="panel profile-card profile-personal" onSubmit={saveProfile}>
      <div className="profile-section-heading"><div><p className="eyebrow">Personal details</p><h2>Profile information</h2></div><span>Changes apply to your account</span></div>
      <label className="form-field"><span>Display name</span><input required maxLength={100} value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
      <label className="form-field"><span>Email address <small>Read only</small></span><input value={profile.email} readOnly /><small className="profile-field-note">Contact support if you need to change your email.</small></label>
      <label className="form-field profile-bio-field"><span>Bio</span><textarea rows={3} maxLength={2000} value={bio} onChange={(event) => setBio(event.target.value)} placeholder="A few words about you (optional)" /><small className="profile-field-note">{bio.length}/2000 characters</small></label>
      <label className="form-field"><span>Timezone (IANA name)</span><input required value={timezone} onChange={(event) => setTimezone(event.target.value)} placeholder="Asia/Manila" /></label>
      <div className="profile-actions"><button className="button button-secondary" type="button" onClick={cancelChanges} disabled={saving || !isDirty}><RotateCcw size={15} /> Cancel changes</button><button className="button button-primary" type="submit" disabled={saving || !isDirty}>{saving ? 'Saving…' : <><Check size={16} /> Save changes</>}</button></div>
    </form>
    <section className="panel profile-card" id="notifications"><h2>Notification preferences</h2><p>Security notifications are always delivered. Diary reminders are off until you opt in.</p><div className="profile-preferences">{preferenceLabels.map(([key, label, description]) => <label key={key} className="profile-preference"><span><strong>{label}</strong><small>{description}</small></span><input type="checkbox" checked={preferences[key]} onChange={(event) => setPreferences((current) => ({ ...current, [key]: event.target.checked }))} /></label>)}</div><button className="button button-secondary" type="button" disabled={saving} onClick={() => void savePreferences()}>Save notification preferences</button></section>
    <section className="profile-account-grid" aria-label="Account security settings">
    <form className="panel profile-card" onSubmit={changePassword}><h2>Change password</h2><label className="form-field"><span>Current password</span><input type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label><label className="form-field"><span>New password</span><input type="password" autoComplete="new-password" minLength={8} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /><small className="field-help">At least 8 characters, with uppercase, lowercase, and a number.</small></label><button className="button button-secondary" type="submit" disabled={saving}>Change password</button></form>
    </section>
    <form className="panel profile-card profile-danger-zone" onSubmit={deleteAccount}><p className="eyebrow">Danger zone</p><h2>Delete account</h2><p>Deleting your account permanently removes your profile and associated diary data.</p><label className="form-field"><span>Type DELETE MY ACCOUNT to confirm</span><input required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label><label className="form-field"><span>Confirm with your current password</span><input required type="password" autoComplete="current-password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} /></label><button className="button button-danger" type="submit" disabled={saving || confirmation !== 'DELETE MY ACCOUNT'}>Delete my account</button></form>
    {confirmDelete && <ConfirmDialog title="Permanently delete your account?" description="Your MemoSphere account and its associated data will be deleted. This cannot be undone." confirmLabel="Delete account" busy={saving} error={error} onClose={() => setConfirmDelete(false)} onConfirm={() => void confirmAccountDeletion()} />}
  </div>;
}
