import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  ownerFindUnique: vi.fn(),
  fileFindMany: vi.fn(),
  fileUpsert: vi.fn(),
  driveStatus: vi.fn(),
  listDriveFiles: vi.fn(),
}));

vi.mock('../../config/prisma.js', () => ({
  prisma: {
    owner: { findUnique: state.ownerFindUnique },
    userFile: { findMany: state.fileFindMany, upsert: state.fileUpsert },
  },
}));

vi.mock('../../utils/owner.js', () => ({
  getOwnerForUser: async (userId: string) => ({ id: `owner-${userId}` }),
}));

vi.mock('./google-drive.service.js', () => ({
  getGoogleDriveStatus: state.driveStatus,
  listGoogleDriveFiles: state.listDriveFiles,
}));

import { listUserFiles } from './files.service.js';

const records = new Map<string, Record<string, unknown>>();

beforeEach(() => {
  vi.clearAllMocks();
  records.clear();
  state.driveStatus.mockResolvedValue({ configured: true, state: 'connected', email: 'drive@example.test' });
  state.listDriveFiles.mockResolvedValue([]);
  state.fileUpsert.mockImplementation(({ where, create, update }: {
    where: { ownerId_driveFileId: { ownerId: string; driveFileId: string } };
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }) => {
    const key = `${where.ownerId_driveFileId.ownerId}:${where.ownerId_driveFileId.driveFileId}`;
    const previous = records.get(key);
    const record = previous
      ? { ...previous, ...update }
      : { id: `record-${where.ownerId_driveFileId.driveFileId}`, ...create };
    records.set(key, record);
    return Promise.resolve(record);
  });
  state.fileFindMany.mockImplementation(({ where }: { where: { ownerId: string; category?: string } }) => Promise.resolve(
    Array.from(records.values()).filter((file) => file.ownerId === where.ownerId && (!where.category || file.category === where.category)),
  ));
});

describe('Google Drive file synchronization', () => {
  it('returns an empty result for a connected account with no accessible files', async () => {
    await expect(listUserFiles('user-a')).resolves.toEqual([]);
    expect(state.listDriveFiles).toHaveBeenCalledWith('user-a');
    expect(state.fileFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerId: 'owner-user-a' } }));
  });

  it('does not expose file metadata synchronized for a different MemoSphere owner', async () => {
    records.set('owner-user-b:private-file-123', {
      id: 'private-record',
      ownerId: 'owner-user-b',
      driveFileId: 'private-file-123',
      name: 'private.pdf',
      mime: 'application/pdf',
      size: 12n,
      category: 'document',
      isDriveManaged: false,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });

    await expect(listUserFiles('user-a')).resolves.toEqual([]);
    expect(state.fileFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerId: 'owner-user-a' } }));
  });

  it('syncs metadata once per owner and Drive ID while preserving app-managed metadata', async () => {
    records.set('owner-user-a:drive-file-123', {
      id: 'existing-record',
      ownerId: 'owner-user-a',
      driveFileId: 'drive-file-123',
      name: 'Old name.pdf',
      mime: 'application/pdf',
      size: 10n,
      category: 'credential',
      isDriveManaged: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    state.listDriveFiles.mockResolvedValue([{
      id: 'drive-file-123',
      name: 'Current name.pdf',
      mimeType: 'application/pdf',
      size: '42',
      modifiedTime: '2026-12-01T10:00:00.000Z',
    }]);

    const result = await listUserFiles('user-a');
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'existing-record',
      ownerId: 'owner-user-a',
      name: 'Current name.pdf',
      size: 42n,
      category: 'credential',
      isDriveManaged: true,
      availability: 'available',
    });
    expect(state.fileUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { ownerId_driveFileId: { ownerId: 'owner-user-a', driveFileId: 'drive-file-123' } },
      update: { name: 'Current name.pdf', mime: 'application/pdf', size: 42n },
    }));

    await listUserFiles('user-a');
    expect(records.size).toBe(1);
  });

  it('creates imported Drive records as read-only entries scoped to the signed-in owner', async () => {
    state.listDriveFiles.mockResolvedValue([{
      id: 'image-file-123',
      name: 'photo.png',
      mimeType: 'image/png',
      size: '0',
      modifiedTime: null,
    }]);

    const result = await listUserFiles('user-a');
    expect(result[0]).toMatchObject({
      ownerId: 'owner-user-a',
      driveFileId: 'image-file-123',
      category: 'photo',
      isDriveManaged: false,
      availability: 'available',
    });
    expect(state.fileUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ ownerId: 'owner-user-a', isDriveManaged: false }),
    }));
    expect(state.fileFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerId: 'owner-user-a' } }));
  });

  it('keeps stale database metadata and marks it unavailable instead of deleting it', async () => {
    records.set('owner-user-a:stale-file-123', {
      id: 'stale-record',
      ownerId: 'owner-user-a',
      driveFileId: 'stale-file-123',
      name: 'MemoSphere_System_Documentation.pdf',
      mime: 'application/pdf',
      size: 100n,
      category: 'document',
      isDriveManaged: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });

    const result = await listUserFiles('user-a');
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: 'stale-record', availability: 'not_found' });
    expect(records.size).toBe(1);
  });

  it('keeps existing file metadata visible when Drive is not connected', async () => {
    state.driveStatus.mockResolvedValue({ configured: true, state: 'not_connected', email: null });
    state.fileFindMany.mockResolvedValue([{ id: 'existing-record', ownerId: 'owner-user-a', name: 'saved.pdf' }]);

    await expect(listUserFiles('user-a')).resolves.toEqual([{ id: 'existing-record', ownerId: 'owner-user-a', name: 'saved.pdf' }]);
    expect(state.listDriveFiles).not.toHaveBeenCalled();
  });
});
