import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';

const db = vi.hoisted(() => ({ findMany: vi.fn(), count: vi.fn() }));

vi.mock('../../config/prisma.js', () => ({
  prisma: { diaryEntry: { findMany: db.findMany, count: db.count } },
}));

import { listEntries } from './diary.repository.js';

describe('listEntries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.findMany.mockResolvedValue([]);
    db.count.mockResolvedValue(11);
  });

  it('applies owner isolation and requested pagination to both queries', async () => {
    const filter: Prisma.DiaryEntryWhereInput = { status: 'PRESERVED' };
    const [entries, total] = await listEntries('diary-owner', filter, 2, 10, 'oldest');

    expect(entries).toEqual([]);
    expect(total).toBe(11);
    expect(db.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ownerId: 'diary-owner', ...filter },
      orderBy: { entryDate: 'asc' },
      skip: 10,
      take: 10,
    }));
    expect(db.count).toHaveBeenCalledWith({ where: { ownerId: 'diary-owner', ...filter } });
  });
});
