import { randomUUID } from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import { AccessDenied, ConflictError, ProviderFailureError, ResourceNotFound } from '../../exceptions/index.js';
import { getOwnerForUser } from '../../utils/owner.js';
import { sanitizeDriveFileName } from './files.validation.js';
import type { driveUploadSchema, fileCreateSchema, playlistCreateSchema } from './files.validation.js';
import { getGoogleDriveStatus, googleDriveRequest, googleDriveUploadRequest, listGoogleDriveFiles, type GoogleDriveFile } from './google-drive.service.js';
import type { z } from 'zod';

const MAX_PLAYLISTS = 30;

async function syncDriveFile(ownerId: string, driveFile: GoogleDriveFile) {
  let size: bigint;
  try {
    size = BigInt(driveFile.size);
  } catch {
    throw new ProviderFailureError('Google Drive returned invalid file size metadata. Try again shortly.');
  }
  if (size > 18_446_744_073_709_551_615n) {
    throw new ProviderFailureError('Google Drive returned invalid file size metadata. Try again shortly.');
  }
  const modifiedAt = driveFile.modifiedTime ? new Date(driveFile.modifiedTime) : undefined;
  if (modifiedAt && Number.isNaN(modifiedAt.getTime())) {
    throw new ProviderFailureError('Google Drive returned invalid file date metadata. Try again shortly.');
  }
  await prisma.userFile.upsert({
    where: { ownerId_driveFileId: { ownerId, driveFileId: driveFile.id } },
    create: {
      ownerId,
      driveFileId: driveFile.id,
      name: driveFile.name,
      mime: driveFile.mimeType,
      size,
      category: driveFile.mimeType.startsWith('image/') ? 'photo' : 'document',
      isDriveManaged: false,
      ...(modifiedAt ? { createdAt: modifiedAt } : {}),
    },
    update: { name: driveFile.name, mime: driveFile.mimeType, size },
  });
}

export async function listUserFiles(userId: string, category?: string) {
  const owner = await getOwnerForUser(userId);
  const where = { ownerId: owner.id, ...(category ? { category } : {}) };
  const status = await getGoogleDriveStatus(userId);
  if (status.state !== 'connected') {
    return prisma.userFile.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  }

  const driveFiles = await listGoogleDriveFiles(userId);
  for (let offset = 0; offset < driveFiles.length; offset += 10) {
    await Promise.all(driveFiles.slice(offset, offset + 10).map((driveFile) => syncDriveFile(owner.id, driveFile)));
  }

  const activeIds = new Set(driveFiles.map((file) => file.id));
  const records = await prisma.userFile.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  return records.map((file) => ({ ...file, availability: activeIds.has(file.driveFileId) ? 'available' as const : 'not_found' as const }));
}

export async function createUserFile(userId: string, input: z.infer<typeof fileCreateSchema>) {
  const owner = await getOwnerForUser(userId);
  try {
    const file = await prisma.userFile.create({ data: { ...input, size: BigInt(input.size), ownerId: owner.id } });
    return { ...file, size: file.size.toString() };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') throw new ConflictError('This Drive file is already in your file list.');
    throw error;
  }
}

async function ensureDriveFolder(userId: string, name: string, parentId?: string) {
  const conditions = [`name='${name}'`, "mimeType='application/vnd.google-apps.folder'", 'trashed=false'];
  if (parentId) conditions.push(`'${parentId}' in parents`);
  const query = encodeURIComponent(conditions.join(' and '));
  const found = await googleDriveRequest(userId, `/files?q=${query}&pageSize=20&fields=files(id)`);
  const listing = await found.json() as { files?: Array<{ id?: unknown }> };
  const id = listing.files?.find((item) => typeof item.id === 'string')?.id;
  if (typeof id === 'string') return id;
  const created = await googleDriveRequest(userId, '/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', ...(parentId ? { parents: [parentId] } : {}) }),
  });
  const folder = await created.json() as { id?: unknown };
  if (typeof folder.id !== 'string') throw new ProviderFailureError('Google Drive did not return the new folder ID.');
  return folder.id;
}

export async function uploadUserFile(userId: string, input: z.infer<typeof driveUploadSchema>, content: Buffer) {
  const root = await ensureDriveFolder(userId, 'MemoSphere Files');
  const folder = await ensureDriveFolder(userId, input.category === 'photo' ? 'Photos' : input.category === 'credential' ? 'Credentials' : 'Documents', root);
  const boundary = `memosphere-${randomUUID()}`;
  const metadata = Buffer.from(JSON.stringify({ name: sanitizeDriveFileName(input.name), mimeType: input.mime, parents: [folder] }));
  const separator = Buffer.from(`--${boundary}\r\n`);
  const body = Buffer.concat([
    separator,
    Buffer.from('Content-Type: application/json; charset=UTF-8\r\n\r\n'),
    metadata,
    Buffer.from(`\r\n--${boundary}\r\nContent-Type: ${input.mime}\r\n\r\n`),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const response = await googleDriveUploadRequest(userId, '/files?uploadType=multipart&fields=id', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  const uploaded = await response.json() as { id?: unknown };
  if (typeof uploaded.id !== 'string' || !/^[A-Za-z0-9_-]{8,200}$/.test(uploaded.id)) {
    throw new ProviderFailureError('Google Drive returned an invalid file ID.');
  }
  try {
    return await createUserFile(userId, { ...input, driveFileId: uploaded.id });
  } catch (error) {
    try {
      await googleDriveRequest(userId, `/files/${encodeURIComponent(uploaded.id)}`, { method: 'DELETE' });
    } catch (cleanupError) {
      console.error(JSON.stringify({ event: 'google_drive.upload.cleanup_failed', message: cleanupError instanceof Error ? cleanupError.message : 'Unknown cleanup failure.' }));
    }
    throw error;
  }
}

export async function getOwnedUserFile(userId: string, id: string) {
  const owner = await getOwnerForUser(userId);
  const file = await prisma.userFile.findFirst({ where: { id, ownerId: owner.id } });
  if (!file) throw new ResourceNotFound('File not found.');
  return file;
}

export async function getUserDriveFileContent(userId: string, id: string) {
  const file = await getOwnedUserFile(userId, id);
  if (!file.isDriveManaged) throw new AccessDenied('This file is listed from Google Drive. Open it in Drive to preview or download it.');
  const response = await googleDriveRequest(userId, `/files/${encodeURIComponent(file.driveFileId)}?alt=media`);
  return { file, content: Buffer.from(await response.arrayBuffer()) };
}

export async function getUserDriveFileLink(userId: string, id: string) {
  const file = await getOwnedUserFile(userId, id);
  const response = await googleDriveRequest(userId, `/files/${encodeURIComponent(file.driveFileId)}?fields=webViewLink`);
  const result = await response.json() as { webViewLink?: unknown };
  if (typeof result.webViewLink !== 'string') throw new ProviderFailureError('Google Drive did not return a file link.');
  return result.webViewLink;
}

export async function renameUserFile(userId: string, id: string, name: string) {
  const owner = await getOwnerForUser(userId);
  const file = await prisma.userFile.findFirst({ where: { id, ownerId: owner.id } });
  if (!file) throw new ResourceNotFound('File not found.');
  if (!file.isDriveManaged) throw new AccessDenied('This file is listed from Google Drive and cannot be renamed from MemoSphere.');
  await googleDriveRequest(userId, `/files/${encodeURIComponent(file.driveFileId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  const result = await prisma.userFile.updateMany({ where: { id, ownerId: owner.id }, data: { name } });
  if (!result.count) throw new ResourceNotFound('File not found.');
  const updated = await prisma.userFile.findFirst({ where: { id, ownerId: owner.id } });
  if (!updated) throw new ResourceNotFound('File not found.');
  return { ...updated, size: updated.size.toString() };
}

export async function deleteUserFile(userId: string, id: string) {
  const owner = await getOwnerForUser(userId);
  const file = await prisma.userFile.findFirst({ where: { id, ownerId: owner.id } });
  if (file) {
    if (!file.isDriveManaged) throw new AccessDenied('This file is listed from Google Drive and cannot be moved to trash from MemoSphere.');
    await googleDriveRequest(userId, `/files/${encodeURIComponent(file.driveFileId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    });
  }
  const result = await prisma.userFile.deleteMany({ where: { id, ownerId: owner.id } });
  if (!result.count) throw new ResourceNotFound('File not found.');
}

async function youtubeTitle(input: { kind: 'playlist' | 'video'; youtubePlaylistId: string | null; youtubeVideoId: string | null }) {
  const fallback = input.kind === 'playlist' ? 'YouTube playlist' : 'YouTube video';
  try {
    const sourceUrl = input.kind === 'playlist' ? `https://www.youtube.com/playlist?list=${input.youtubePlaylistId}` : `https://www.youtube.com/watch?v=${input.youtubeVideoId}`;
    const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(sourceUrl)}&format=json`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return fallback;
    const result = await response.json() as { title?: unknown };
    return typeof result.title === 'string' && result.title.trim() ? result.title.trim().slice(0, 200) : fallback;
  } catch {
    return fallback;
  }
}

export async function listUserPlaylists(userId: string) {
  const owner = await getOwnerForUser(userId);
  return prisma.userPlaylist.findMany({ where: { ownerId: owner.id }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] });
}

export async function createUserPlaylist(userId: string, input: z.infer<typeof playlistCreateSchema>) {
  const owner = await getOwnerForUser(userId);
  const duplicateWhere = input.kind === 'playlist' ? { ownerId: owner.id, youtubePlaylistId: input.youtubePlaylistId } : { ownerId: owner.id, youtubeVideoId: input.youtubeVideoId };
  const existing = await prisma.userPlaylist.findFirst({ where: duplicateWhere });
  if (existing) throw new ConflictError('Already added.');
  const title = await youtubeTitle(input);
  return prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw<Array<{ id: string }>>`SELECT id FROM owners WHERE id = ${owner.id} FOR UPDATE`;
    const duplicate = await transaction.userPlaylist.findFirst({ where: duplicateWhere });
    if (duplicate) throw new ConflictError('Already added.');
    const count = await transaction.userPlaylist.count({ where: { ownerId: owner.id } });
    if (count >= MAX_PLAYLISTS) throw new ConflictError(`You can save up to ${MAX_PLAYLISTS} YouTube items.`);
    return transaction.userPlaylist.create({ data: { ownerId: owner.id, kind: input.kind, youtubePlaylistId: input.youtubePlaylistId, youtubeVideoId: input.youtubeVideoId, startSeconds: input.startSeconds, title, position: count } });
  });
}

export async function renameUserPlaylist(userId: string, id: string, title: string) {
  const owner = await getOwnerForUser(userId);
  const result = await prisma.userPlaylist.updateMany({ where: { id, ownerId: owner.id }, data: { title } });
  if (!result.count) throw new ResourceNotFound('Playlist not found.');
  const playlist = await prisma.userPlaylist.findFirst({ where: { id, ownerId: owner.id } });
  if (!playlist) throw new ResourceNotFound('Playlist not found.');
  return playlist;
}

export async function deleteUserPlaylist(userId: string, id: string) {
  const owner = await getOwnerForUser(userId);
  const result = await prisma.userPlaylist.deleteMany({ where: { id, ownerId: owner.id } });
  if (!result.count) throw new ResourceNotFound('Playlist not found.');
}

