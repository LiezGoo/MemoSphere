import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  appendFinalizedEntry: vi.fn(),
  classifyEmotion: vi.fn(),
  createEntry: vi.fn(),
  findEntry: vi.fn(),
  getOwnerForUser: vi.fn(),
  prismaTransaction: vi.fn(),
  recordAudit: vi.fn(),
  updateEntry: vi.fn(),
}));

vi.mock('../../config/prisma.js', () => ({ prisma: { $transaction: mocks.prismaTransaction } }));
vi.mock('../../utils/owner.js', () => ({ getOwnerForUser: mocks.getOwnerForUser }));
vi.mock('../../utils/audit.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('./diary.repository.js', () => ({
  createEntry: mocks.createEntry,
  createVersion: vi.fn(),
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
import { createDiaryEntry } from './diary.service.js';

describe('createDiaryEntry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOwnerForUser.mockResolvedValue({ id: 'owner-1' });
    mocks.classifyEmotion.mockResolvedValue(null);
    mocks.createEntry.mockResolvedValue({
      id: 'entry-1',
      title: 'Saved entry',
      category: 'Reflections',
      originalContent: 'Saved content.',
      transcript: null,
      inputMethod: 'TEXT',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    mocks.appendFinalizedEntry.mockResolvedValue({ hash: 'entry-hash', previousHash: 'previous-hash' });
    mocks.findEntry.mockResolvedValue(null);
    mocks.prismaTransaction.mockImplementation(async (callback) => callback({}));
  });

  it('uses a longer interactive transaction timeout for multi-table diary creation', async () => {
    await createDiaryEntry('user-1', diaryCreateSchema.parse({ originalContent: 'Saved content.' }));

    expect(mocks.prismaTransaction).toHaveBeenCalledWith(
      expect.any(Function),
      { timeout: 15_000 },
    );
    expect(mocks.updateEntry).toHaveBeenCalled();
  });
});
