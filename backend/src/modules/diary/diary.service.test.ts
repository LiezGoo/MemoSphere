import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  appendFinalizedEntry: vi.fn(),
  classifyEmotion: vi.fn(),
  createEntry: vi.fn(),
  diaryEntryUpdateMany: vi.fn(),
  finalizeEntry: vi.fn(),
  findEntry: vi.fn(),
  getOwnerForUser: vi.fn(),
  prismaTransaction: vi.fn(),
  recordAudit: vi.fn(),
  updateEntry: vi.fn(),
}));

vi.mock('../../config/prisma.js', () => ({ prisma: { $transaction: mocks.prismaTransaction, diaryEntry: { updateMany: mocks.diaryEntryUpdateMany } } }));
vi.mock('../../utils/owner.js', () => ({ getOwnerForUser: mocks.getOwnerForUser }));
vi.mock('../../utils/audit.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('./diary.repository.js', () => ({
  createEntry: mocks.createEntry,
  createVersion: vi.fn(),
  finalizeEntry: mocks.finalizeEntry,
  findEntry: mocks.findEntry,
  listEntries: vi.fn(),
  softDeleteEntry: vi.fn(),
  updateEntry: mocks.updateEntry,
}));
vi.mock('./entry-store.repository.js', () => ({
  appendFinalizedEntry: mocks.appendFinalizedEntry,
  verifyOwnerEntryChain: vi.fn(),
}));
vi.mock('./cloudinary.js', () => ({
  deleteCloudinaryAsset: vi.fn(),
  signedCloudinaryUrl: vi.fn(),
  verifyCloudinaryAsset: vi.fn(),
}));
vi.mock('./emotion.js', () => ({ classifyEmotion: mocks.classifyEmotion }));

import { diaryCreateSchema } from './diary.validation.js';
import { classifyDiaryEntryEmotion, createDiaryEntry } from './diary.service.js';

const createdEntry = {
  id: 'entry-1',
  ownerId: 'owner-1',
  title: 'Saved entry',
  category: 'Reflections',
  originalContent: 'Saved content.',
  normalizedContent: null,
  transcript: null,
  inputMethod: 'TEXT' as const,
  entryDate: new Date('2026-01-01T00:00:00.000Z'),
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  status: 'PRESERVED',
  isFavorite: false,
  tags: [],
  media: [],
  photos: [],
  versions: [],
};

describe('createDiaryEntry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOwnerForUser.mockResolvedValue({ id: 'owner-1' });
    mocks.classifyEmotion.mockResolvedValue(null);
    mocks.createEntry.mockResolvedValue(createdEntry);
    mocks.appendFinalizedEntry.mockResolvedValue({ hash: 'entry-hash', previousHash: 'previous-hash' });
    mocks.finalizeEntry.mockResolvedValue(createdEntry);
    mocks.findEntry.mockResolvedValue(null);
    mocks.prismaTransaction.mockImplementation(async (callback) => callback({}));
  });

  it('commits the finalized record before returning and leaves emotion classification optional', async () => {
    const timings: Record<string, number> = {};
    const created = await createDiaryEntry('user-1', diaryCreateSchema.parse({ originalContent: 'Saved content.' }), (stage, durationMs) => { timings[stage] = durationMs; });

    expect(mocks.prismaTransaction).toHaveBeenCalledWith(
      expect.any(Function),
      { timeout: 15_000 },
    );
    expect(mocks.finalizeEntry).toHaveBeenCalledWith('entry-1', expect.objectContaining({ previousHash: 'previous-hash', contentHash: 'entry-hash' }), expect.any(Object));
    expect(created.entry).toEqual(expect.objectContaining({ id: 'entry-1', content: 'Saved content.' }));
    expect(created.emotionTask).toEqual({ id: 'entry-1', ownerId: 'owner-1', originalContent: 'Saved content.' });
    expect(created.entry).not.toHaveProperty('ownerId');
    expect(created.entry).not.toHaveProperty('latestVersion');
    expect(mocks.findEntry).not.toHaveBeenCalled();
    expect(mocks.classifyEmotion).not.toHaveBeenCalled();
    expect(timings).toEqual(expect.objectContaining({ owner_lookup: expect.any(Number), entry_write: expect.any(Number), transaction: expect.any(Number) }));
  });

  it('persists classification after save without overwriting an existing emotion', async () => {
    mocks.classifyEmotion.mockResolvedValue({ emotion: 'JOY', confidence: 0.9, reason: 'Positive tone.' });
    mocks.diaryEntryUpdateMany.mockResolvedValue({ count: 1 });
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    await classifyDiaryEntryEmotion({ id: 'entry-1', ownerId: 'owner-1', originalContent: 'A private saved memory.' });

    expect(mocks.diaryEntryUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'entry-1', ownerId: 'owner-1', status: 'PRESERVED', emotion: null, emotionSource: null },
      data: expect.objectContaining({ emotion: 'JOY', emotionSource: 'AI' }),
    }));
    expect(info.mock.calls[0]?.[0]).not.toContain('A private saved memory.');
    info.mockRestore();
  });

  it('logs optional classification failures without logging diary text', async () => {
    mocks.classifyEmotion.mockRejectedValue(new Error('provider failed'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await classifyDiaryEntryEmotion({ id: 'entry-1', ownerId: 'owner-1', originalContent: 'Sensitive diary content.' });

    expect(warning.mock.calls[0]?.[0]).not.toContain('Sensitive diary content.');
    expect(JSON.parse(String(warning.mock.calls[0]?.[0]))).toEqual(expect.objectContaining({ event: 'diary.emotion.classification', outcome: 'failed' }));
    warning.mockRestore();
  });
});
