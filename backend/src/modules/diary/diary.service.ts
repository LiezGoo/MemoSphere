import type { Prisma } from '@prisma/client';
import { performance } from 'node:perf_hooks';
import { prisma } from '../../config/prisma.js';
import { EntryNotFound } from '../../exceptions/index.js';
import { recordAudit } from '../../utils/audit.js';
import { getOwnerForUser } from '../../utils/owner.js';
import { createEntry, createVersion, finalizeEntry, findEntry, listEntries, softDeleteEntry, updateEntry } from './diary.repository.js';
import { appendFinalizedEntry, verifyOwnerEntryChain, type EntryAppendTiming } from './entry-store.repository.js';
import type { z } from 'zod';
import { diaryCreateSchema, diaryListSchema, diaryUpdateSchema } from './diary.validation.js';
import { deleteCloudinaryAsset, signedCloudinaryUrl, verifyCloudinaryAsset } from './cloudinary.js';
import { classifyEmotion } from './emotion.js';
import { currentEntryText } from './diary-content.js';
import { diaryEntryFromRecord } from '../../models/entry-mappers.js';

export type DiaryCreateStage = 'owner_lookup' | 'attachment_verification' | 'entry_write' | 'chain_owner_lock' | 'chain_read' | 'chain_hash' | 'chain_write' | 'entry_finalize' | 'audit_write' | 'transaction';
export type DiaryCreateTiming = (stage: DiaryCreateStage, durationMs: number) => void;
const chainTimingStage: Record<Parameters<EntryAppendTiming>[0], DiaryCreateStage> = {
  owner_lock: 'chain_owner_lock',
  chain_read: 'chain_read',
  chain_hash: 'chain_hash',
  chain_write: 'chain_write',
};

async function measureStage<T>(onTiming: DiaryCreateTiming | undefined, stage: DiaryCreateStage, operation: () => Promise<T>): Promise<T> {
  const startedAt = performance.now();
  try { return await operation(); }
  finally { onTiming?.(stage, Number((performance.now() - startedAt).toFixed(2))); }
}

function entryTitle(content: string, photoCount: number) {
  const firstLine = content.split(/\r?\n/).find((line) => line.trim())?.trim();
  return firstLine?.slice(0, 200) || (photoCount ? 'Photo entry' : 'Diary memory');
}

function toDiaryDomainEntry(entry: NonNullable<Awaited<ReturnType<typeof findEntry>>>) {
  const currentContent = currentEntryText(entry);
  return diaryEntryFromRecord({
    id: entry.id,
    ownerId: entry.ownerId,
    title: entryTitle(currentContent, entry.photos.length),
    category: entry.category,
    originalContent: entry.originalContent,
    normalizedContent: entry.normalizedContent,
    entryDate: entry.entryDate,
    tags: entry.tags,
  });
}

function toEntry(entry: NonNullable<Awaited<ReturnType<typeof findEntry>>>) {
  const domainEntry = toDiaryDomainEntry(entry);
  const content = domainEntry.render();
  return { ...entry, title: domainEntry.title, content, media: entry.media.map((media) => ({ ...media, byteSize: media.byteSize.toString() })), photos: entry.photos.map((photo) => ({ ...photo, thumbnailUrl: signedCloudinaryUrl(photo.cloudinaryPublicId, 'c_fill,w_480,h_480,q_auto,f_auto'), fullUrl: signedCloudinaryUrl(photo.cloudinaryPublicId, 'c_limit,w_2000,h_2000,q_auto,f_auto') })), preview: content.replace(/^\s+/, '').slice(0, 180), access: 'Private', mediaCount: entry.media.length, photoCount: entry.photos.length, latestVersion: entry.versions.at(-1) ?? null };
}

function toCreatedEntry(entry: Awaited<ReturnType<typeof finalizeEntry>>) {
  const content = currentEntryText(entry);
  const domainEntry = diaryEntryFromRecord({
    id: entry.id,
    ownerId: entry.ownerId,
    title: entryTitle(content, entry.photos.length),
    category: entry.category,
    originalContent: entry.originalContent,
    normalizedContent: entry.normalizedContent,
    entryDate: entry.entryDate,
  });
  return {
    id: entry.id,
    title: domainEntry.title,
    category: entry.category,
    originalContent: entry.originalContent,
    normalizedContent: entry.normalizedContent,
    transcript: entry.transcript,
    inputMethod: entry.inputMethod,
    content: domainEntry.render(),
    preview: content.replace(/^\s+/, '').slice(0, 180),
    entryDate: entry.entryDate,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    status: entry.status,
    isFavorite: entry.isFavorite,
    emotion: entry.emotion,
    emotionConfidence: entry.emotionConfidence,
    emotionReason: entry.emotionReason,
    emotionSource: entry.emotionSource,
    access: 'Private',
    mediaCount: 0,
    media: [],
    photoCount: entry.photos.length,
    photos: entry.photos.map((photo) => ({
      ...photo,
      thumbnailUrl: signedCloudinaryUrl(photo.cloudinaryPublicId, 'c_fill,w_480,h_480,q_auto,f_auto'),
      fullUrl: signedCloudinaryUrl(photo.cloudinaryPublicId, 'c_limit,w_2000,h_2000,q_auto,f_auto'),
    })),
  };
}

export async function listDiaryEntries(userId: string, input: z.infer<typeof diaryListSchema>) {
  const owner = await getOwnerForUser(userId);
  const filter: Prisma.DiaryEntryWhereInput = { status: input.archived ? 'ARCHIVED' : 'PRESERVED', ...(input.favorites ? { isFavorite: true } : {}), ...(input.withPhotos ? { photos: { some: {} } } : {}), ...(input.withAudio ? { OR: [{ inputMethod: 'VOICE' }, { media: { some: { mediaType: { in: ['AUDIO', 'VOICE_MESSAGE'] } } } }] } : {}), ...(input.search ? { AND: [{ OR: [{ title: { contains: input.search } }, { originalContent: { contains: input.search } }, { normalizedContent: { contains: input.search } }] }] } : {}), ...(input.category ? { category: input.category } : {}), ...(input.from || input.to ? { entryDate: { ...(input.from ? { gte: input.from } : {}), ...(input.to ? { lte: input.to } : {}) } } : {}) };
  const [entries, total] = await listEntries(owner.id, filter, input.page, input.pageSize, input.sort);
  return { entries: entries.map((entry) => { const domainEntry = toDiaryDomainEntry(entry); const content = domainEntry.render(); return { ...entry, title: domainEntry.title, content, media: entry.media.map((media) => ({ ...media, byteSize: media.byteSize.toString() })), photos: entry.photos.map((photo) => ({ ...photo, thumbnailUrl: signedCloudinaryUrl(photo.cloudinaryPublicId, 'c_fill,w_240,h_240,q_auto,f_auto') })), preview: content.replace(/^\s+/, '').slice(0, 180), access: 'Private', mediaCount: entry.media.length, photoCount: entry.photos.length }; }), pagination: { page: input.page, pageSize: input.pageSize, total, totalPages: Math.ceil(total / input.pageSize) } };
}

export async function setDiaryEntryFavorite(userId: string, id: string, isFavorite: boolean) {
  const owner = await getOwnerForUser(userId);
  const existing = await findEntry(owner.id, id);
  if (!existing) throw new EntryNotFound('Diary entry not found.');
  await prisma.diaryEntry.updateMany({ where: { id, ownerId: owner.id, status: { not: 'DELETED' } }, data: { isFavorite } });
  await recordAudit({ ownerId: owner.id, actorUserId: userId, action: isFavorite ? 'DIARY_ENTRY_FAVORITED' : 'DIARY_ENTRY_UNFAVORITED', resourceType: 'DIARY_ENTRY', resourceId: id, result: 'ALLOWED' });
  return getDiaryEntry(userId, id);
}

export async function setDiaryEntryArchived(userId: string, id: string, archived: boolean) {
  const owner = await getOwnerForUser(userId);
  const existing = await findEntry(owner.id, id);
  if (!existing) throw new EntryNotFound('Diary entry not found.');
  await prisma.diaryEntry.updateMany({ where: { id, ownerId: owner.id, status: { not: 'DELETED' } }, data: { status: archived ? 'ARCHIVED' : 'PRESERVED' } });
  await recordAudit({ ownerId: owner.id, actorUserId: userId, action: archived ? 'DIARY_ENTRY_ARCHIVED' : 'DIARY_ENTRY_RESTORED', resourceType: 'DIARY_ENTRY', resourceId: id, result: 'ALLOWED' });
  return getDiaryEntry(userId, id);
}

export async function getDiaryEntry(userId: string, id: string) {
  const owner = await getOwnerForUser(userId);
  const record = await findEntry(owner.id, id);
  if (!record) throw new EntryNotFound('Diary entry not found.');
  return toEntry(record);
}

export async function createDiaryEntry(userId: string, input: z.infer<typeof diaryCreateSchema>, onTiming?: DiaryCreateTiming) {
  const owner = await measureStage(onTiming, 'owner_lookup', () => getOwnerForUser(userId));
  const originalContent = input.originalContent.trim();
  const assets = await measureStage(onTiming, 'attachment_verification', () => Promise.all(input.photoPublicIds.map((id) => verifyCloudinaryAsset(userId, id))));
  const fallbackTitle = entryTitle(originalContent, assets.length);
  const fallbackDate = new Date();
  const finalizedEntry = await measureStage(onTiming, 'transaction', () => prisma.$transaction(async (transaction) => {
    const title = input.title.trim() || fallbackTitle;
    const created = await measureStage(onTiming, 'entry_write', () => createEntry({ owner: { connect: { id: owner.id } }, title, category: input.category, originalContent, transcript: input.transcript, inputMethod: input.inputMethod, entryDate: fallbackDate, contentHash: 'PENDING', status: 'PRESERVED', versions: originalContent ? { create: { versionNumber: 1, writingMode: 'VERBATIM', sourceContent: originalContent, processedContent: originalContent } } : undefined, photos: assets.length ? { create: assets.map((asset, position) => ({ ownerId: owner.id, cloudinaryPublicId: asset.public_id, width: asset.width, height: asset.height, bytes: asset.bytes, position })) } : undefined }, transaction));
    const immutableContent = JSON.stringify([created.title, created.category, created.originalContent, created.transcript, created.inputMethod, assets.map((asset) => asset.public_id)]);
    const finalized = await appendFinalizedEntry(
      { id: created.id, ownerId: owner.id, content: immutableContent, entryType: 'DIARY_ENTRY', createdAt: created.createdAt },
      transaction,
      (stage, durationMs) => onTiming?.(chainTimingStage[stage], Number(durationMs.toFixed(2))),
    );
    const updatedEntry = await measureStage(onTiming, 'entry_finalize', () => finalizeEntry(created.id, { entryDate: created.createdAt, previousHash: finalized.previousHash, contentHash: finalized.hash }, transaction));
    await measureStage(onTiming, 'audit_write', () => recordAudit({ ownerId: owner.id, actorUserId: userId, action: 'DIARY_ENTRY_CREATED', resourceType: 'DIARY_ENTRY', resourceId: created.id, result: 'ALLOWED' }, transaction));
    return updatedEntry;
  }, { timeout: 15_000 }));
  return {
    entry: toCreatedEntry(finalizedEntry),
    emotionTask: { id: finalizedEntry.id, ownerId: owner.id, originalContent },
  };
}

export async function classifyDiaryEntryEmotion(entry: { id: string; ownerId: string; originalContent: string }) {
  const startedAt = performance.now();
  try {
    const result = await classifyEmotion(entry.originalContent);
    let updateMs = 0;
    if (result.emotion) {
      const updateStartedAt = performance.now();
      await prisma.diaryEntry.updateMany({
        where: { id: entry.id, ownerId: entry.ownerId, status: 'PRESERVED', emotion: null, emotionSource: null },
        data: { emotion: result.emotion, emotionConfidence: result.confidence, emotionReason: result.reason, emotionSource: 'AI', emotionUpdatedAt: new Date() },
      });
      updateMs = Number((performance.now() - updateStartedAt).toFixed(2));
    }
    console.info(JSON.stringify({
      event: 'diary.emotion.classification',
      outcome: result.emotion ? 'classified' : 'no_result',
      classificationMs: Number((performance.now() - startedAt - updateMs).toFixed(2)),
      persistenceMs: updateMs,
    }));
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'diary.emotion.classification',
      outcome: 'failed',
      durationMs: Number((performance.now() - startedAt).toFixed(2)),
      errorType: error instanceof Error ? error.name : 'UnknownError',
    }));
  }
}

export async function verifyDiaryEntryChain(userId: string) {
  const owner = await getOwnerForUser(userId);
  await verifyOwnerEntryChain(owner.id);
  return { valid: true as const };
}

export async function updateDiaryEntry(userId: string, id: string, input: z.infer<typeof diaryUpdateSchema>) {
  const owner = await getOwnerForUser(userId);
  const existing = await findEntry(owner.id, id);
  if (!existing) throw new EntryNotFound('Diary entry not found.');
  const { content, ...entryFields } = input;
  delete entryFields.entryDate;
  const entry = await prisma.$transaction(async (transaction) => {
    const updated = await updateEntry(id, { ...entryFields, ...(content ? { normalizedContent: content } : {}) }, transaction);
    if (content) {
      await createVersion({ diaryEntry: { connect: { id } }, versionNumber: (existing.versions.at(-1)?.versionNumber ?? 0) + 1, writingMode: 'VERBATIM', sourceContent: content, processedContent: content }, transaction);
    }
    await recordAudit({ ownerId: owner.id, actorUserId: userId, action: 'DIARY_ENTRY_UPDATED', resourceType: 'DIARY_ENTRY', resourceId: id, result: 'ALLOWED' }, transaction);
    return updated;
  });
  return toEntry(entry);
}

export async function deleteDiaryEntry(userId: string, id: string) {
  const owner = await getOwnerForUser(userId);
  if (!await findEntry(owner.id, id)) throw new EntryNotFound('Diary entry not found.');
  const photos = await prisma.entryPhoto.findMany({ where: { entryId: id }, select: { cloudinaryPublicId: true } });
  await Promise.all(photos.map((photo) => deleteCloudinaryAsset(photo.cloudinaryPublicId)));
  await prisma.$transaction(async (transaction) => {
    await softDeleteEntry(id, transaction);
    await recordAudit({ ownerId: owner.id, actorUserId: userId, action: 'DIARY_ENTRY_DELETED', resourceType: 'DIARY_ENTRY', resourceId: id, result: 'ALLOWED' }, transaction);
  });
}
