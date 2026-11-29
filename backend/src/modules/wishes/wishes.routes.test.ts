import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ ownerFindUnique: vi.fn(), wishesFindUnique: vi.fn(), wishesUpsert: vi.fn() }));

vi.mock('../../config/prisma.js', () => ({
  prisma: {
    owner: { findUnique: db.ownerFindUnique },
    letterOfWishes: { findUnique: db.wishesFindUnique, upsert: db.wishesUpsert },
  },
}));

import { createWishesRouter } from './wishes.routes.js';
import { errorHandler } from '../../middleware/errorHandler.js';
import type { AuthService, SafeUser } from '../auth/auth.types.js';

const user: SafeUser = { id: 'wishes-user', fullName: 'Wishes Owner', email: 'wishes@example.test', accountStatus: 'ACTIVE', createdAt: new Date('2026-01-01T00:00:00.000Z') };
const authService: AuthService = {
  async register() { return user; },
  async login() { return { user, sessionToken: 'wishes-session', expiresAt: new Date('2026-12-01T00:00:00.000Z') }; },
  async logout() {},
  async getUserFromSession(token) { return token === 'wishes-session' ? user : null; },
};

function app() {
  const server = express();
  server.use(express.json());
  server.use('/api/letter-of-wishes', createWishesRouter(authService));
  server.use(errorHandler);
  return server;
}

beforeEach(() => {
  vi.clearAllMocks();
  db.ownerFindUnique.mockResolvedValue({ id: 'owner-1', userId: user.id, displayName: user.fullName });
  db.wishesFindUnique.mockResolvedValue({ id: 'letter-1', ownerId: 'owner-1', title: 'For family', content: 'My wishes.', createdAt: new Date('2026-03-01T00:00:00.000Z'), updatedAt: new Date('2026-03-02T00:00:00.000Z') });
  db.wishesUpsert.mockResolvedValue({ id: 'letter-1', ownerId: 'owner-1', title: 'For family', content: 'My wishes.', createdAt: new Date('2026-03-01T00:00:00.000Z'), updatedAt: new Date('2026-03-02T00:00:00.000Z') });
});

describe('Letter of Wishes domain mapping', () => {
  it('returns the existing API record shape when reading a letter', async () => {
    const response = await request(app()).get('/api/letter-of-wishes').set('Cookie', 'alaala_session=wishes-session').expect(200);
    expect(response.body.data.wishes).toEqual({
      id: 'letter-1', ownerId: 'owner-1', title: 'For family', content: 'My wishes.',
      createdAt: '2026-03-01T00:00:00.000Z', updatedAt: '2026-03-02T00:00:00.000Z',
    });
  });

  it('validates and maps domain content before persisting without changing the API response shape', async () => {
    const response = await request(app())
      .put('/api/letter-of-wishes')
      .set('Cookie', 'alaala_session=wishes-session')
      .send({ title: '  For family  ', content: 'My wishes.' })
      .expect(200);

    expect(db.wishesUpsert).toHaveBeenCalledWith({
      where: { ownerId: 'owner-1' },
      update: { title: 'For family', content: 'My wishes.' },
      create: { ownerId: 'owner-1', title: 'For family', content: 'My wishes.' },
    });
    expect(response.body.data.wishes).toHaveProperty('createdAt');
    expect(response.body.data.wishes).not.toHaveProperty('tags');
  });

  it('rejects invalid input before constructing or saving a letter', async () => {
    await request(app())
      .put('/api/letter-of-wishes')
      .set('Cookie', 'alaala_session=wishes-session')
      .send({ title: ' ', content: 'My wishes.' })
      .expect(400);
    expect(db.wishesUpsert).not.toHaveBeenCalled();
  });
});
