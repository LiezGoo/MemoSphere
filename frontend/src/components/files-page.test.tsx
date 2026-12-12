import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  listPlaylists: vi.fn(),
  driveStatus: vi.fn(),
  connectDrive: vi.fn(),
  completeDriveAuthorization: vi.fn(),
  disconnectDrive: vi.fn(),
  upload: vi.fn(),
  content: vi.fn(),
  link: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  addPlaylist: vi.fn(),
  renamePlaylist: vi.fn(),
  removePlaylist: vi.fn(),
}));

vi.mock('@/services/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(
      public readonly status: number,
      message: string,
      public readonly requestId?: string,
      public readonly url?: string,
      public readonly retryAfterSeconds?: number,
      public readonly code?: string,
    ) {
      super(message);
    }
  },
  filesService: mocks,
}));

import FilesPage from './files-page.js';
import { ApiError } from '@/services/api';

const sampleFile = {
  id: 'record-1',
  driveFileId: 'drive-file-1',
  name: 'MemoSphere_System_Documentation.pdf',
  mime: 'application/pdf',
  size: '1024',
  category: 'document' as const,
  createdAt: '2026-12-01T10:00:00.000Z',
  isDriveManaged: true,
  availability: 'available' as const,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue([]);
  mocks.listPlaylists.mockResolvedValue([]);
  mocks.driveStatus.mockResolvedValue({ configured: true, state: 'connected', email: 'drive@example.test' });
  mocks.connectDrive.mockResolvedValue('https://accounts.google.com/');
  mocks.completeDriveAuthorization.mockResolvedValue('connected');
  mocks.disconnectDrive.mockResolvedValue({ disconnected: true, warning: null });
  mocks.upload.mockResolvedValue(sampleFile);
  mocks.content.mockResolvedValue({ blob: new Blob(), filename: null });
  mocks.link.mockResolvedValue('https://drive.google.com/');
  mocks.rename.mockResolvedValue(sampleFile);
  mocks.remove.mockResolvedValue(undefined);
  mocks.addPlaylist.mockResolvedValue({ id: 'playlist-1', title: 'Playlist', youtubePlaylistId: 'PL1234567890', position: 0, createdAt: '2026-12-01T00:00:00.000Z' });
  mocks.renamePlaylist.mockResolvedValue({ id: 'playlist-1', title: 'Playlist', youtubePlaylistId: 'PL1234567890', position: 0, createdAt: '2026-12-01T00:00:00.000Z' });
  mocks.removePlaylist.mockResolvedValue(undefined);
  window.history.replaceState({}, '', '/files');
});

afterEach(() => cleanup());

describe('Files page Google Drive retrieval states', () => {
  it('shows loading while file retrieval is pending', () => {
    mocks.list.mockReturnValue(new Promise(() => undefined));
    render(<FilesPage />);
    expect(screen.getByText('Preparing your private library...')).toBeTruthy();
  });

  it('shows a connected empty state when Drive returns no files', async () => {
    render(<FilesPage />);
    expect(await screen.findByText('No accessible files found')).toBeTruthy();
    expect(screen.getByText(/This connected Google Drive account has no accessible files/)).toBeTruthy();
    expect(screen.queryByText(/temporarily unavailable/i)).toBeNull();
  });

  it('displays retrieved file name, MIME type, and size', async () => {
    mocks.list.mockResolvedValue([sampleFile]);
    render(<FilesPage />);
    expect(await screen.findByText(sampleFile.name)).toBeTruthy();
    expect(screen.getByText(/application\/pdf/)).toBeTruthy();
    expect(screen.getByText(/1\.0 KB/)).toBeTruthy();
  });

  it('shows a retry action for temporary retrieval errors', async () => {
    mocks.list.mockRejectedValueOnce(new ApiError(502, 'Google Drive is temporarily unavailable.', undefined, undefined, undefined, 'PROVIDER_FAILURE'));
    render(<FilesPage />);
    expect(await screen.findByText('Google Drive is temporarily unavailable. Try again shortly.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
  });

  it('does not show a connection-success message when post-authorization file retrieval fails', async () => {
    window.history.replaceState({}, '', '/files?googleDrive=connected');
    mocks.list.mockRejectedValue(new ApiError(502, 'Google Drive is temporarily unavailable.', undefined, undefined, undefined, 'PROVIDER_FAILURE'));
    render(<FilesPage />);
    expect(await screen.findByText('Google Drive authorization completed, but file retrieval failed. Use Retry to check the specific error.')).toBeTruthy();
    expect(screen.queryByText('Google Drive connected successfully.')).toBeNull();
  });

  it('offers authorization renewal for insufficient scope errors', async () => {
    mocks.list.mockRejectedValue(new ApiError(403, 'Needs additional authorization.', undefined, undefined, undefined, 'GOOGLE_DRIVE_INSUFFICIENT_PERMISSIONS'));
    render(<FilesPage />);
    expect(await screen.findByText(/needs additional authorization to list your files/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Update Google Drive access' })).toBeTruthy();
  });

  it('does not label incomplete OAuth permissions as connected', async () => {
    mocks.driveStatus.mockResolvedValue({
      configured: true,
      state: 'insufficient_permissions',
      email: 'drive@example.test',
      permissionsVerified: true,
    });
    render(<FilesPage />);
    expect(await screen.findByText('Google Drive permissions incomplete')).toBeTruthy();
    expect(screen.queryByText('Google Drive connected')).toBeNull();
  });

  it('shows saved metadata as unavailable without deleting it when Drive no longer lists its file ID', async () => {
    mocks.list.mockResolvedValue([{ ...sampleFile, availability: 'not_found' }]);
    render(<FilesPage />);
    expect(await screen.findByText('No accessible files found')).toBeTruthy();
    expect(screen.getByText(sampleFile.name)).toBeTruthy();
    expect(screen.getByText('Saved file details not found in this Google Drive account')).toBeTruthy();
    expect(screen.getByRole('button', { name: `Retry checking ${sampleFile.name}` })).toBeTruthy();
  });

  it('prompts reconnection when the Google authorization is expired', async () => {
    mocks.driveStatus.mockResolvedValue({ configured: true, state: 'expired', email: 'drive@example.test' });
    render(<FilesPage />);
    expect(await screen.findByText('This Google Drive connection expired or was revoked. Reconnect to continue.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reconnect Google Drive' })).toBeTruthy();
  });
});
