import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({
  classifyDiaryEntryEmotion: vi.fn(),
  createDiaryEntry: vi.fn(),
  deleteDiaryEntry: vi.fn(),
  getDiaryEntry: vi.fn(),
  listDiaryEntries: vi.fn(),
  setDiaryEntryArchived: vi.fn(),
  setDiaryEntryFavorite: vi.fn(),
  updateDiaryEntry: vi.fn(),
  verifyDiaryEntryChain: vi.fn(),
}));

vi.mock('./diary.service.js', () => service);

import { assignRequestId } from '../../middleware/requestId.js';
import { errorHandler } from '../../middleware/errorHandler.js';
import type { SafeUser, AuthService } from '../auth/auth.types.js';
import { createDiaryRouter } from './diary.routes.js';

const user: SafeUser = {
  id: 'diary-user',
  fullName: 'Diary Owner',
  email: 'diary@example.test',
  accountStatus: 'ACTIVE',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

const authService: AuthService = {
  async register() { return user; },
  async login() { return { user, sessionToken: 'diary-session', expiresAt: new Date('2026-12-01T00:00:00.000Z') }; },
  async logout() {},
  async getUserFromSession(token) { return token === 'diary-session' ? user : null; },
};

function app() {
  const server = express();
  server.use(express.json());
  server.use(assignRequestId);
  server.use('/api/diary', createDiaryRouter(authService));
  server.use(errorHandler);
  return server;
}

beforeEach(() => {
  vi.clearAllMocks();
  service.listDiaryEntries.mockResolvedValue({
    entries: [{ id: 'persisted-entry', title: 'A saved memory', content: 'Persisted diary content.' }],
    pagination: { page: 2, pageSize: 10, total: 11, totalPages: 2 },
  });
});

describe('GET /api/diary/entries', () => {
  it('preserves authenticated ownership, pagination, and persisted entry response data', async () => {
    const response = await request(app())
      .get('/api/diary/entries?page=2&pageSize=10&sort=oldest')
      .set('Cookie', 'alaala_session=diary-session')
      .expect(200);

    expect(service.listDiaryEntries).toHaveBeenCalledWith(user.id, {
      page: 2,
      pageSize: 10,
      sort: 'oldest',
    });
    expect(response.body).toEqual({
      success: true,
      data: {
        entries: [{ id: 'persisted-entry', title: 'A saved memory', content: 'Persisted diary content.' }],
        pagination: { page: 2, pageSize: 10, total: 11, totalPages: 2 },
      },
    });
  });

  it('rejects unauthenticated requests without listing entries', async () => {
    await request(app()).get('/api/diary/entries?page=1&pageSize=20').expect(401);
    expect(service.listDiaryEntries).not.toHaveBeenCalled();
  });
});

describe('POST /api/diary/entries', () => {
  it('creates an entry for the authenticated owner and returns the persisted record', async () => {
    const entry = { id: 'new-entry', title: 'A new memory', originalContent: 'Saved content.' };
    const emotionTask = { id: entry.id, ownerId: 'diary-owner', originalContent: entry.originalContent };
    service.createDiaryEntry.mockResolvedValue({ entry, emotionTask });
    service.classifyDiaryEntryEmotion.mockReturnValue(new Promise(() => undefined));
    const queuedCallbacks: Array<() => void> = [];
    vi.stubGlobal('setImmediate', (callback: () => void) => { queuedCallbacks.push(callback); return 0; });

    const response = await request(app())
      .post('/api/diary/entries')
      .set('Cookie', 'alaala_session=diary-session')
      .send({ title: entry.title, originalContent: entry.originalContent })
      .expect(201);

    expect(service.createDiaryEntry).toHaveBeenCalledWith(user.id, expect.objectContaining({
      title: entry.title,
      originalContent: entry.originalContent,
      category: 'Reflections',
      inputMethod: 'TEXT',
      photoPublicIds: [],
    }), expect.any(Function));
    expect(response.body.data.entry).toEqual(entry);
    expect(service.classifyDiaryEntryEmotion).not.toHaveBeenCalled();
    expect(queuedCallbacks).toHaveLength(1);
    queuedCallbacks[0]?.();
    expect(service.classifyDiaryEntryEmotion).toHaveBeenCalledWith(emotionTask);
    vi.unstubAllGlobals();
  });
});
