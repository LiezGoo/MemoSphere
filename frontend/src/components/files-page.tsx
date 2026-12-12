'use client';

import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { AlertCircle, Check, Cloud, Download, ExternalLink, File, FileImage, FileText, FolderOpen, LoaderCircle, Music2, Play, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { ApiError, filesService, type GoogleDriveStatus, type UserFile, type UserFileCategory, type UserPlaylist } from '@/services/api';
import Modal from '@/components/modal';
import { SectionSkeleton } from '@/components/loading-states';
import ConfirmDialog from '@/components/confirm-dialog';

const PLAYLIST_API_URL = `${process.env.NEXT_PUBLIC_API_BASE_URL ?? (process.env.NODE_ENV === 'development' ? 'http://localhost:4000' : '')}/api/files/playlists`;
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const PHOTO_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif', 'image/bmp', 'image/tiff']);
const DOCUMENT_MIMES = new Set(['application/pdf', 'application/msword', 'application/rtf', 'text/rtf', 'text/plain', 'text/csv', 'text/markdown', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint', 'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet', 'application/vnd.oasis.opendocument.presentation']);
const BLOCKED_FILE_EXTENSION = /\.(?:exe|dll|com|bat|cmd|msi|ps1|sh|bash|zsh|js|mjs|cjs|jsx|ts|tsx|php|py|pyc|rb|pl|vbs|vbe|jar|class|wasm|hta|html?|svg|apk|dmg|pkg|deb|rpm|scr|pif|app)$/i;
const categoryLabels: Record<UserFileCategory, string> = { photo: 'Photos', document: 'Documents', credential: 'Credentials' };

type UploadTask = { id: string; file: File; category: UserFileCategory; progress: number; state: 'uploading' | 'failed' | 'cancelled' | 'completed'; error?: string };

function safeName(name: string) { return name.normalize('NFKC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_').replace(/\s+/g, ' ').replace(/^\.+/, '').trim().slice(0, 255) || 'untitled-file'; }
function fileCategory(file: File): UserFileCategory | null {
  if (PHOTO_MIMES.has(file.type.toLowerCase())) return 'photo';
  if (DOCUMENT_MIMES.has(file.type.toLowerCase())) return 'document';
  return null;
}
function formatSize(value: string | number, mime?: string) {
  const size = Number(value);
  if (!Number.isFinite(size)) return 'Unknown size';
  if (size === 0 && mime?.startsWith('application/vnd.google-apps.')) return 'Size not provided';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
export default function FilesPage() {
  const uploadControllers = useRef(new Map<string, AbortController>());
  const fileInput = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [driveStatus, setDriveStatus] = useState<GoogleDriveStatus | null>(null);
  const [driveStatusError, setDriveStatusError] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [driveMessage, setDriveMessage] = useState('');
  const [files, setFiles] = useState<UserFile[]>([]);
  const [playlists, setPlaylists] = useState<UserPlaylist[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [loadingPlaylists, setLoadingPlaylists] = useState(true);
  const [filesError, setFilesError] = useState('');
  const [filesNeedAuthorization, setFilesNeedAuthorization] = useState(false);
  const [playlistsError, setPlaylistsError] = useState('');
  const [playlistLoadReference, setPlaylistLoadReference] = useState('');
  const [category, setCategory] = useState<'all' | UserFileCategory>('all');
  const [uploadCategory, setUploadCategory] = useState<'auto' | UserFileCategory>('auto');
  const [mobileTab, setMobileTab] = useState<'files' | 'playlists'>('files');
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<{ name: string; url: string; type: string } | null>(null);
  const [busyFileId, setBusyFileId] = useState('');
  const [renameFile, setRenameFile] = useState<UserFile | null>(null);
  const [renamePlaylist, setRenamePlaylist] = useState<UserPlaylist | null>(null);
  const [deleteFile, setDeleteFile] = useState<UserFile | null>(null);
  const [deletePlaylist, setDeletePlaylist] = useState<UserPlaylist | null>(null);
  const [deleteFileError, setDeleteFileError] = useState('');
  const [deletePlaylistError, setDeletePlaylistError] = useState('');
  const [deletingPlaylist, setDeletingPlaylist] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [playlistBusy, setPlaylistBusy] = useState(false);
  const [playlistChoice, setPlaylistChoice] = useState<'playlist' | 'video'>('playlist');
  const loadFiles = useCallback(async () => {
    setLoadingFiles(true); setFilesError(''); setFilesNeedAuthorization(false);
    try { setFiles(await filesService.list()); return true; }
    catch (error) {
      if (error instanceof ApiError && error.status === 401 && error.code !== 'GOOGLE_DRIVE_CONNECTION_EXPIRED') setFilesError('Your session has expired. Sign in again to see your files.');
      else if (error instanceof ApiError && error.code === 'GOOGLE_DRIVE_INSUFFICIENT_PERMISSIONS') {
        setFilesNeedAuthorization(true);
        setFilesError('Google Drive needs additional authorization to list your files. Update the Google Drive access below, then retry.');
      } else if (error instanceof ApiError && error.code === 'GOOGLE_DRIVE_CONNECTION_EXPIRED') {
        setDriveStatus((current) => ({ configured: true, state: 'expired', email: current?.email ?? null }));
        setFilesError('Your Google Drive connection needs to be renewed. Reconnect Google Drive, then retry.');
      } else if (error instanceof ApiError && error.code === 'SERVICE_UNAVAILABLE') setFilesError(error.message);
      else if (error instanceof ApiError && (error.status === 502 || error.code === 'PROVIDER_FAILURE')) setFilesError('Google Drive is temporarily unavailable. Try again shortly.');
      else setFilesError('Your files could not be loaded. Try again shortly.');
      return false;
    }
    finally { setLoadingFiles(false); }
  }, []);
  const loadPlaylists = useCallback(async () => {
    setLoadingPlaylists(true); setPlaylistsError(''); setPlaylistLoadReference('');
    try { setPlaylists(await filesService.listPlaylists()); }
    catch (error) {
      if (error instanceof ApiError && error.status === 401) setPlaylistsError('Your session has expired. Sign in again to see playlists.');
      else if (process.env.NODE_ENV === 'development' && error instanceof ApiError) setPlaylistsError(`Playlist request failed: GET ${error.url ?? PLAYLIST_API_URL} returned ${error.status}. ${error.message}`);
      else if (process.env.NODE_ENV === 'development') setPlaylistsError(`Playlist request failed before a response: GET ${PLAYLIST_API_URL}. ${error instanceof Error ? error.message : 'Network request failed.'}`);
      else { setPlaylistsError('Your playlists could not be loaded. Try again.'); if (error instanceof ApiError) setPlaylistLoadReference(error.requestId ?? ''); }
    }
    finally { setLoadingPlaylists(false); }
  }, []);
  const loadDriveStatus = useCallback(async () => {
    setDriveStatusError(false);
    try {
      const status = await filesService.driveStatus();
      setDriveStatus(status);
      return status;
    }
    catch {
      setDriveStatus(null);
      setDriveStatusError(true);
      return null;
    }
  }, []);
  useEffect(() => { void loadFiles(); void loadPlaylists(); void loadDriveStatus(); }, [loadFiles, loadPlaylists, loadDriveStatus]);
  useEffect(() => {
    const playlistId = new URLSearchParams(window.location.search).get('playlist');
    if (!playlistId || !playlists.some((item) => item.id === playlistId)) return;
    setMobileTab('playlists');
    document.getElementById(`saved-music-${playlistId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [playlists]);
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('googleDrive');
    if (!result) return;
    if (result === 'connected') setDriveMessage('Google Drive authorization completed. Checking your connection…');
    else if (result === 'denied') setDriveMessage('Google Drive authorization was cancelled. You can connect whenever you are ready.');
    else setDriveMessage('Google Drive could not be connected. Check the OAuth configuration and try again.');
    const url = new URL(window.location.href);
    url.searchParams.delete('googleDrive');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    void loadDriveStatus().then(async (status) => {
      if (result === 'connected') {
        if (status?.state === 'connected') {
          const filesLoaded = await loadFiles();
          setDriveMessage(filesLoaded ? 'Google Drive connected and authorized successfully.' : 'Google Drive authorization completed, but file retrieval failed. Use Retry to check the specific error.');
        } else if (status?.state === 'insufficient_permissions') {
          setDriveMessage('Google Drive is connected, but the required file permissions are missing. Update Drive access and approve all requested permissions.');
        } else setDriveMessage('Google Drive authorization finished, but the connection could not be verified. Reconnect and try again.');
      }
    });
  }, [loadDriveStatus, loadFiles]);
  useEffect(() => () => { uploadControllers.current.forEach((controller) => controller.abort()); }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  const connectDrive = async () => {
    setConnecting(true); setDriveMessage('');
    try {
      const authorizationUrl = await filesService.connectDrive();
      window.location.assign(authorizationUrl);
    } catch (error) {
      setDriveMessage(error instanceof Error ? error.message : 'Google Drive could not be connected. Try again.');
    } finally { setConnecting(false); }
  };

  const disconnectDrive = async () => {
    setConnecting(true);
    try {
      const result = await filesService.disconnectDrive();
      await loadDriveStatus();
      setDriveMessage(result.warning ?? 'Google Drive disconnected.');
    } catch (error) {
      setDriveMessage(error instanceof Error ? error.message : 'Google Drive could not be disconnected. Try again.');
    } finally { setConnecting(false); }
  };

  const uploadOne = async (file: File, categoryValue: UserFileCategory, taskId: string) => {
    if (driveStatus?.state === 'insufficient_permissions') { setDriveMessage('Update Google Drive access and approve the required file permissions before uploading.'); setTasks((current) => current.map((task) => task.id === taskId ? { ...task, state: 'failed', error: 'Update Google Drive access before retrying.' } : task)); return; }
    if (driveStatus?.state !== 'connected') { setDriveMessage('Connect Google Drive before uploading.'); setTasks((current) => current.map((task) => task.id === taskId ? { ...task, state: 'failed', error: 'Connect Google Drive before retrying.' } : task)); return; }
    const controller = new AbortController();
    uploadControllers.current.set(taskId, controller);
    const taskUpdate = (update: Partial<UploadTask>) => setTasks((current) => current.map((task) => task.id === taskId ? { ...task, ...update } : task));
    taskUpdate({ state: 'uploading', progress: 0, error: undefined });
    try {
      if (file.size > MAX_FILE_SIZE) throw new Error('Each file must be 25 MB or smaller.');
      if (file.size === 0) throw new Error('This file is empty. Choose a file with content.');
      if (BLOCKED_FILE_EXTENSION.test(file.name)) throw new Error('Executable and script files are not allowed.');
      const categoryFromMime = fileCategory(file);
      if (!categoryFromMime) throw new Error('Choose an image, PDF, Office document, or text file. Executables and scripts are not allowed.');
      if (categoryValue === 'photo' && categoryFromMime !== 'photo') throw new Error('Photos must use an approved image format.');
      if (categoryValue !== 'photo' && categoryFromMime !== 'document') throw new Error('Documents must use an approved document or text format.');
      await filesService.upload(file, categoryValue, controller.signal, (progress) => taskUpdate({ progress }));
      taskUpdate({ progress: 100, state: 'completed' });
      await loadFiles();
      window.setTimeout(() => setTasks((current) => current.filter((task) => task.id !== taskId)), 2200);
    } catch (error) {
      const message = controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError') ? 'Upload cancelled.' : error instanceof Error ? error.message : 'Upload failed. Retry the file.';
      taskUpdate({ state: message.includes('cancelled') ? 'cancelled' : 'failed', error: message });
      if (message.includes('expired') || message.includes('Reconnect')) { setDriveMessage(message); void loadDriveStatus(); }
    } finally { uploadControllers.current.delete(taskId); }
  };

  const queueFiles = (selected: FileList | File[]) => {
    const items = Array.from(selected);
    if (!items.length) return;
    const queued = items.map((file) => {
      const detected = fileCategory(file);
      const categoryValue: UserFileCategory = uploadCategory === 'auto' ? detected ?? 'document' : uploadCategory;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setTasks((current) => [...current, { id, file, category: categoryValue, progress: 0, state: 'uploading' }]);
      void uploadOne(file, categoryValue, id);
      return id;
    });
    void queued;
  };
  const cancelUpload = (task: UploadTask) => { uploadControllers.current.get(task.id)?.abort(); setTasks((current) => current.map((item) => item.id === task.id ? { ...item, state: 'cancelled', error: 'Upload cancelled.' } : item)); };

  const driveFileAction = async (file: UserFile, action: 'preview' | 'download') => {
    if (driveStatus?.state !== 'connected') { setDriveMessage('Connect Google Drive to preview or download files.'); return; }
    setBusyFileId(file.id);
    try {
      const { blob } = await filesService.content(file.id, action === 'download');
      const url = URL.createObjectURL(blob);
      if (action === 'preview') setPreview({ name: file.name, url, type: file.mime });
      else { const anchor = document.createElement('a'); anchor.href = url; anchor.download = file.name; document.body.appendChild(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch (error) { setDriveMessage(error instanceof Error ? error.message : `Google Drive could not ${action} this file.`); void loadDriveStatus(); }
    finally { setBusyFileId(''); }
  };
  const openInDrive = async (file: UserFile) => {
    if (driveStatus?.state !== 'connected') { setDriveMessage('Connect Google Drive to open this file.'); return; }
    try {
      const link = await filesService.link(file.id);
      window.open(link, '_blank', 'noopener,noreferrer');
    } catch (error) { setDriveMessage(error instanceof Error ? error.message : 'Google Drive could not open this file.'); void loadDriveStatus(); }
  };
  const removeFile = async (file: UserFile) => {
    setDeleteFileError('');
    if (driveStatus?.state !== 'connected') { const message = 'Connect Google Drive to delete files.'; setDriveMessage(message); setDeleteFileError(message); return; }
    setBusyFileId(file.id);
    try {
      await filesService.remove(file.id); setFiles((current) => current.filter((item) => item.id !== file.id)); setDeleteFile(null);
    } catch (error) { const message = error instanceof Error ? error.message : 'The file could not be moved to Drive trash.'; setDriveMessage(message); setDeleteFileError(message); void loadDriveStatus(); }
    finally { setBusyFileId(''); }
  };
  const saveFileName = async (event: FormEvent) => {
    event.preventDefault(); if (!renameFile || driveStatus?.state !== 'connected') { setDriveMessage('Reconnect Google Drive before renaming files.'); return; }
    const name = safeName(renameValue); setBusyFileId(renameFile.id);
    try {
      const updated = await filesService.rename(renameFile.id, name); setFiles((current) => current.map((file) => file.id === updated.id ? updated : file)); setRenameFile(null);
    } catch (error) { setDriveMessage(error instanceof Error ? error.message : 'The file could not be renamed.'); void loadDriveStatus(); }
    finally { setBusyFileId(''); }
  };

  const submitPlaylist = async (event: FormEvent) => {
    event.preventDefault(); if (!playlistUrl.trim()) return;
    setPlaylistBusy(true); setPlaylistsError('');
    try {
      const saved = await filesService.addPlaylist(playlistUrl.trim(), playlistChoice);
      setPlaylists((current) => current.some((item) => item.id === saved.id) ? current : [...current, saved]);
      setPlaylistUrl(''); setPlaylistChoice('playlist');
      window.dispatchEvent(new Event('memosphere:playlists-updated'));
      void loadPlaylists();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setPlaylistsError('Your session has expired. Sign in again, then save the playlist.');
      else if (error instanceof ApiError && error.status === 409) setPlaylistsError(error.message);
      else if (error instanceof ApiError && error.status === 422) setPlaylistsError("That doesn't look like a YouTube link.");
      else if (error instanceof ApiError && error.status === 429) setPlaylistsError('Too many playlist changes. Wait a little and try again.');
      else if (error instanceof ApiError && error.status >= 500) setPlaylistsError('A server error prevented saving this playlist. Try again later.');
      else if (error instanceof TypeError) setPlaylistsError('MemoSphere could not reach the server. Check your connection and try again.');
      else setPlaylistsError('The playlist could not be saved. Try again.');
    }
    finally { setPlaylistBusy(false); }
  };
  const savePlaylistTitle = async (event: FormEvent) => {
    event.preventDefault(); if (!renamePlaylist) return;
    try { const item = await filesService.renamePlaylist(renamePlaylist.id, renameValue.trim()); setPlaylists((current) => current.map((playlist) => playlist.id === item.id ? item : playlist)); setRenamePlaylist(null); window.dispatchEvent(new Event('memosphere:playlists-updated')); }
    catch (error) { setPlaylistsError(error instanceof ApiError ? error.message : 'The playlist title could not be saved.'); }
  };
  const removePlaylist = async (playlist: UserPlaylist) => {
    setDeletePlaylistError(''); setDeletingPlaylist(true);
    try { await filesService.removePlaylist(playlist.id); setPlaylists((current) => current.filter((item) => item.id !== playlist.id)); setDeletePlaylist(null); window.dispatchEvent(new Event('memosphere:playlists-updated')); }
    catch { const message = 'The playlist could not be removed. Try again.'; setPlaylistsError(message); setDeletePlaylistError(message); }
    finally { setDeletingPlaylist(false); }
  };
  const playPlaylist = (playlist: UserPlaylist) => window.dispatchEvent(new CustomEvent<UserPlaylist>('memosphere:play-playlist', { detail: playlist }));
  const playAll = () => window.dispatchEvent(new CustomEvent<UserPlaylist[]>('memosphere:play-queue', { detail: playlists }));
  const hasBothIds = (() => { try { const parsed = new URL(playlistUrl); return Boolean(parsed.searchParams.get('list') && (parsed.searchParams.get('v') || /^\/(?:shorts|embed|live)\//.test(parsed.pathname) || parsed.hostname === 'youtu.be')); } catch { return false; } })();

  const visibleFiles = files.filter((file) => category === 'all' || file.category === category);
  const activeFiles = visibleFiles.filter((file) => file.availability !== 'not_found');
  const unavailableFiles = visibleFiles.filter((file) => file.availability === 'not_found');
  const categoryTabKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const options: Array<'all' | UserFileCategory> = ['all', 'photo', 'document', 'credential'];
    const index = options.indexOf(category);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length;
    setCategory(options[next]);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  const mobileTabKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' || event.key === 'ArrowLeft' ? 'files' : 'playlists';
    setMobileTab(next);
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[role="tab"][aria-label="${next}"]`)?.focus();
  };
  const dropFiles = (event: DragEvent<HTMLDivElement>) => { event.preventDefault(); setDragging(false); if (event.dataTransfer.files.length) queueFiles(event.dataTransfer.files); };
  const driveConnected = driveStatus?.state === 'connected';
  const drivePermissionsMissing = driveStatus?.state === 'insufficient_permissions';
  const driveMessageIsNotice = driveMessage.startsWith('Google Drive connected') || driveMessage.startsWith('Google Drive disconnected') || driveMessage.startsWith('Google Drive authorization was cancelled') || driveMessage.startsWith('Google Drive authorization completed') || driveMessage.startsWith('Google Drive authorization completed');

  return <section className="files-page">
    <header className="files-page-heading"><p className="eyebrow">Your private library</p><h1>Files</h1><p>Keep important files in your own Google Drive and YouTube close by.</p></header>
    <div className="files-mobile-tabs" role="tablist" aria-label="Files and playlists"><button type="button" role="tab" aria-label="files" aria-selected={mobileTab === 'files'} onClick={() => setMobileTab('files')} onKeyDown={mobileTabKey}>Files</button><button type="button" role="tab" aria-label="playlists" aria-selected={mobileTab === 'playlists'} onClick={() => setMobileTab('playlists')} onKeyDown={mobileTabKey}>Playlists</button></div>
    <div className="files-page-layout">
      <div className={`files-main-column${mobileTab !== 'files' ? ' mobile-hidden' : ''}`}>
        <section className="files-drive-card" aria-label="Google Drive connection">
          <div className="files-drive-icon"><Cloud size={22} /></div><div className="files-drive-copy"><strong>{driveConnected ? 'Google Drive connected' : drivePermissionsMissing ? 'Google Drive permissions incomplete' : driveStatus?.state === 'expired' ? 'Google Drive needs reconnecting' : driveStatus?.state === 'not_configured' ? 'Google Drive is not configured' : driveStatusError ? 'Google Drive status unavailable' : 'Your files stay in your Drive'}</strong><span>{driveConnected || drivePermissionsMissing ? driveStatus.email : driveStatus?.state === 'expired' ? driveStatus.email : 'Connect your own Google Drive to add, preview, and manage files.'}</span></div>
          {driveConnected || drivePermissionsMissing ? <><button type="button" className="files-secondary-button" disabled={connecting} onClick={() => void connectDrive()}>{connecting ? 'Updating access…' : 'Update Drive access'}</button>{driveConnected && <button type="button" className="files-secondary-button" disabled={connecting} onClick={() => void disconnectDrive()}>{connecting ? 'Disconnecting…' : 'Disconnect'}</button>}</> : <button type="button" className="files-primary-button" disabled={connecting || driveStatus?.state === 'not_configured'} onClick={() => void connectDrive()}>{connecting ? <><LoaderCircle size={16} className="files-spin" /> Connecting…</> : driveStatus?.state === 'expired' ? 'Reconnect Google Drive' : 'Connect Google Drive'}</button>}
        </section>
        {driveStatus?.state === 'not_configured' && <p className="files-notice" role="status">Google Drive has not been configured by the MemoSphere administrator.</p>}
        {driveStatus?.state === 'expired' && <p className="files-error" role="alert">This Google Drive connection expired or was revoked. Reconnect to continue.</p>}
        {driveStatusError && <p className="files-error" role="alert">Google Drive connection status could not be checked. The backend or Google may be temporarily unavailable. <button type="button" onClick={() => void loadDriveStatus()}>Retry</button></p>}
        {driveMessage && <p className={driveMessageIsNotice ? 'files-notice' : 'files-error'} role={driveMessageIsNotice ? 'status' : 'alert'}>{driveMessage}</p>}
        <div className="files-content-card">
          <div className="files-upload-zone" data-dragging={dragging} onDragEnter={(event) => { event.preventDefault(); setDragging(true); }} onDragOver={(event) => event.preventDefault()} onDragLeave={(event) => { if (event.currentTarget === event.target) setDragging(false); }} onDrop={dropFiles}>
            <span className="files-upload-icon"><Upload size={22} /></span><strong>Drop files here</strong><span>Photos, PDFs, Office files, and text up to 25 MB each</span>
            <label className="files-upload-category">Save to <select value={uploadCategory} onChange={(event) => setUploadCategory(event.target.value as typeof uploadCategory)}><option value="auto">Auto category</option><option value="photo">Photos</option><option value="document">Documents</option><option value="credential">Credentials</option></select></label>
            <button type="button" className="files-primary-button" disabled={!driveConnected} onClick={() => fileInput.current?.click()}><Plus size={16} /> Choose files</button>
            <input ref={fileInput} type="file" multiple hidden accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/avif,image/bmp,image/tiff,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.txt,.csv,.md" onChange={(event) => { if (event.target.files) queueFiles(event.target.files); event.currentTarget.value = ''; }} />
            {!driveConnected && <small>Connect Google Drive before uploading.</small>}
          </div>
          <div className="files-category-tabs" role="tablist" aria-label="Filter files by category">{(['all', 'photo', 'document', 'credential'] as const).map((value) => <button type="button" role="tab" aria-selected={category === value} className={category === value ? 'is-active' : ''} key={value} onClick={() => setCategory(value)} onKeyDown={categoryTabKey}>{value === 'all' ? 'All' : categoryLabels[value]}</button>)}</div>
          {category === 'credential' && <p className="files-credential-notice" role="note">Upload documents like IDs or certificates. Don&apos;t upload plain-text passwords.</p>}
          {tasks.length > 0 && <div className="files-upload-tasks" aria-label="Uploads">{tasks.map((task) => <div className="files-upload-task" key={task.id}><div><strong>{task.file.name}</strong><span>{task.state === 'uploading' ? `Uploading · ${task.progress}%` : task.state === 'completed' ? 'Uploaded to Google Drive' : task.error}</span></div>{task.state === 'uploading' ? <button type="button" aria-label={`Cancel ${task.file.name}`} onClick={() => cancelUpload(task)}><X size={16} /></button> : task.state === 'failed' ? <button type="button" aria-label={`Retry ${task.file.name}`} onClick={() => void uploadOne(task.file, task.category, task.id)}><RefreshCw size={16} /></button> : <Check size={16} aria-label={task.state === 'completed' ? 'Upload complete' : 'Cancelled'} />}<progress max="100" value={task.progress} aria-label={`${task.file.name} upload progress`} /></div>)}</div>}
          <div className="files-list-heading"><div><h2>{category === 'all' ? 'Your files' : categoryLabels[category]}</h2><span>{activeFiles.length} {activeFiles.length === 1 ? 'file' : 'files'}</span></div><button className="files-icon-button" type="button" aria-label="Refresh files" onClick={() => void loadFiles()}><RefreshCw size={16} /></button></div>
          {filesError ? <div className="files-state files-state-error" role="alert"><AlertCircle size={20} /><p>{filesError}</p>{filesNeedAuthorization && <button type="button" onClick={() => void connectDrive()}>Update Google Drive access</button>}<button type="button" onClick={() => void loadFiles()}>Retry</button></div> : loadingFiles ? <SectionSkeleton message="Preparing your private library..." rows={3} /> : activeFiles.length === 0 ? <div className="files-empty-state"><FolderOpen size={27} /><strong>{driveConnected ? 'No accessible files found' : 'No files here yet'}</strong><span>{category === 'all' ? driveConnected ? 'This connected Google Drive account has no accessible files. If you expected files here, select Update Drive access to approve metadata listing.' : 'Connect Drive and upload a file to get started.' : `Files in ${categoryLabels[category].toLowerCase()} will appear here.`}</span></div> : <ul className="files-list">{activeFiles.map((file) => {
            const managed = file.isDriveManaged !== false;
            const canPreview = managed && (file.mime.startsWith('image/') || file.mime === 'application/pdf');
            return <li className="files-list-item" key={file.id}>
            <button type="button" className="files-preview-button" aria-label={`Preview ${file.name}`} disabled={!driveConnected || !canPreview || busyFileId === file.id} onClick={() => void driveFileAction(file, 'preview')}>{file.mime.startsWith('image/') ? <FileImage size={21} /> : file.mime === 'application/pdf' ? <FileText size={21} /> : <File size={21} />}</button>
            <div className="files-item-details"><strong title={file.name}>{file.name}</strong><span>{formatSize(file.size, file.mime)} · {file.mime} · {categoryLabels[file.category]} · {new Date(file.createdAt).toLocaleDateString()}</span></div>
            <div className="files-item-actions"><button type="button" aria-label={`Download ${file.name}`} title={managed ? 'Download' : 'Open this file in Google Drive to download'} disabled={!driveConnected || !managed || busyFileId === file.id} onClick={() => void driveFileAction(file, 'download')}><Download size={16} /></button><button type="button" aria-label={`Rename ${file.name}`} title={managed ? 'Rename' : 'This Drive file cannot be renamed from MemoSphere'} disabled={!driveConnected || !managed || busyFileId === file.id} onClick={() => { setRenameFile(file); setRenameValue(file.name); }}><span aria-hidden="true">Aa</span></button><button type="button" aria-label={`Open ${file.name} in Drive`} title="Open in Drive" disabled={!driveConnected || busyFileId === file.id} onClick={() => void openInDrive(file)}><ExternalLink size={16} /></button><button type="button" aria-label={`Delete ${file.name}`} title={managed ? 'Move to Drive trash' : 'This Drive file cannot be moved to trash from MemoSphere'} disabled={!driveConnected || !managed || busyFileId === file.id} onClick={() => setDeleteFile(file)}>{busyFileId === file.id ? <LoaderCircle size={16} className="files-spin" /> : <Trash2 size={16} />}</button></div>
          </li>;
          })}</ul>}
          {!filesError && !loadingFiles && unavailableFiles.length > 0 && <div className="files-state files-state-error" role="status"><strong>Saved file details not found in this Google Drive account</strong><ul>{unavailableFiles.map((file) => <li key={file.id}>{file.name} <button type="button" aria-label={`Retry checking ${file.name}`} onClick={() => void loadFiles()}>Retry</button></li>)}</ul></div>}
        </div>
      </div>
      <aside className={`files-playlists-panel${mobileTab !== 'playlists' ? ' mobile-hidden' : ''}`} aria-labelledby="files-playlists-title">
        <div className="files-playlist-heading"><span><Music2 size={19} /></span><div><h2 id="files-playlists-title">YouTube</h2><p>Up to 30 videos and playlists</p></div></div>
        <form className="files-playlist-form" onSubmit={(event) => void submitPlaylist(event)}><label htmlFor="playlist-url">Add a YouTube video or playlist</label><input id="playlist-url" type="url" value={playlistUrl} onChange={(event) => setPlaylistUrl(event.target.value)} placeholder="Paste a YouTube link" maxLength={2048} required />{hasBothIds && <fieldset className="youtube-choice"><legend>Choose what to add</legend><label><input type="radio" name="youtube-choice" value="playlist" checked={playlistChoice === 'playlist'} onChange={() => setPlaylistChoice('playlist')} /> Add the playlist</label><label><input type="radio" name="youtube-choice" value="video" checked={playlistChoice === 'video'} onChange={() => setPlaylistChoice('video')} /> Add just this video</label></fieldset>}<button type="submit" className="files-primary-button" disabled={playlistBusy || playlists.length >= 30}>{playlistBusy ? 'Adding…' : 'Add to YouTube'}</button></form>
        <p className="files-youtube-note">Playback is provided by YouTube.</p>
        {playlistsError && <div className="files-error" role="alert">{playlistsError}{playlistLoadReference && <small className="files-error-reference">Reference: {playlistLoadReference}</small>}</div>}
        {!loadingPlaylists && playlists.length > 0 && <button type="button" className="files-secondary-button youtube-play-all" onClick={playAll}>Play all</button>}
        {loadingPlaylists ? <div className="files-skeleton files-playlist-skeleton" role="status" aria-label="Loading YouTube items"><i /><i /></div> : playlists.length === 0 ? <div className="files-playlists-empty"><Music2 size={23} /><span>Add your first YouTube video or playlist.</span></div> : <ul className="files-playlist-list">{playlists.map((playlist) => <li key={playlist.id} id={`saved-music-${playlist.id}`}>
          <div className="files-playlist-card">{playlist.kind === 'video' || playlist.youtubeVideoId ? <div className="youtube-thumb"><img src={`https://i.ytimg.com/vi/${playlist.youtubeVideoId}/hqdefault.jpg`} alt="" /><button type="button" className="files-play-button" aria-label={`Play ${playlist.title}`} onClick={() => playPlaylist(playlist)}><Play size={16} fill="currentColor" /></button></div> : <button type="button" className="files-play-button" aria-label={`Play ${playlist.title}`} onClick={() => playPlaylist(playlist)}><Music2 size={17} /></button>}<div className="files-playlist-copy"><strong title={playlist.title}>{playlist.title}</strong><span>{playlist.kind === 'video' || playlist.youtubeVideoId ? 'YouTube video' : 'YouTube playlist'}</span></div><button type="button" aria-label={`Rename ${playlist.title}`} onClick={() => { setRenamePlaylist(playlist); setRenameValue(playlist.title); }}>Aa</button><button type="button" aria-label={`Remove ${playlist.title}`} onClick={() => setDeletePlaylist(playlist)}><Trash2 size={15} /></button></div>
        </li>)}</ul>}
      </aside>
    </div>
    {renameFile && <Modal onClose={() => setRenameFile(null)} className="files-modal" labelledBy="rename-file-title"><form onSubmit={(event) => void saveFileName(event)}><button type="button" className="files-modal-close" aria-label="Close rename dialog" onClick={() => setRenameFile(null)}><X size={18} /></button><h2 id="rename-file-title">Rename file</h2><label htmlFor="rename-file-input">File name</label><input id="rename-file-input" autoFocus maxLength={255} value={renameValue} onChange={(event) => setRenameValue(event.target.value)} required /><div><button type="button" className="files-secondary-button" onClick={() => setRenameFile(null)}>Cancel</button><button type="submit" className="files-primary-button" disabled={busyFileId === renameFile.id}>Save name</button></div></form></Modal>}
    {renamePlaylist && <Modal onClose={() => setRenamePlaylist(null)} className="files-modal" labelledBy="rename-playlist-title"><form onSubmit={(event) => void savePlaylistTitle(event)}><button type="button" className="files-modal-close" aria-label="Close rename dialog" onClick={() => setRenamePlaylist(null)}><X size={18} /></button><h2 id="rename-playlist-title">Rename playlist</h2><label htmlFor="rename-playlist-input">Playlist title</label><input id="rename-playlist-input" autoFocus maxLength={200} value={renameValue} onChange={(event) => setRenameValue(event.target.value)} required /><div><button type="button" className="files-secondary-button" onClick={() => setRenamePlaylist(null)}>Cancel</button><button type="submit" className="files-primary-button">Save title</button></div></form></Modal>}
    {deleteFile && <ConfirmDialog title="Move file to Google Drive trash?" description={`“${deleteFile.name}” will be moved to your Google Drive trash.`} confirmLabel="Move to trash" busy={busyFileId === deleteFile.id} error={deleteFileError} onClose={() => setDeleteFile(null)} onConfirm={() => void removeFile(deleteFile)} />}
    {deletePlaylist && <ConfirmDialog title="Remove this playlist?" description={`“${deletePlaylist.title}” will be removed from MemoSphere.`} confirmLabel="Remove playlist" busy={deletingPlaylist} error={deletePlaylistError} onClose={() => setDeletePlaylist(null)} onConfirm={() => void removePlaylist(deletePlaylist)} />}
    {preview && <Modal onClose={() => setPreview(null)} size="fluid" className="files-preview-modal" ariaLabel={`Preview ${preview.name}`} contentRef={previewRef}><header><strong>{preview.name}</strong><button type="button" aria-label="Close preview" onClick={() => setPreview(null)}><X size={20} /></button></header>{preview.type === 'application/pdf' ? <iframe title={`PDF preview: ${preview.name}`} src={preview.url} /> : <img src={preview.url} alt={preview.name} />}</Modal>}
  </section>;
}
