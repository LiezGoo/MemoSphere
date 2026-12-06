import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  ownerFindUnique: vi.fn(),
  diaryEntryCount: vi.fn(),
  diaryEntryFindMany: vi.fn(),
  beneficiaryCount: vi.fn(),
  accessPolicyCount: vi.fn(),
  auditLogCount: vi.fn(),
  auditLogFindMany: vi.fn(),
}));

vi.mock('../../config/prisma.js', () => ({
  prisma: {
    owner: { findUnique: db.ownerFindUnique },
    diaryEntry: { count: db.diaryEntryCount, findMany: db.diaryEntryFindMany },
    beneficiary: { count: db.beneficiaryCount },
    accessPolicy: { count: db.accessPolicyCount },
    accessAuditLog: { count: db.auditLogCount, findMany: db.auditLogFindMany },
  },
}));

import { assignRequestId } from '../../middleware/requestId.js';
import { errorHandler } from '../../middleware/errorHandler.js';
import type { SafeUser, AuthService } from '../auth/auth.types.js';
import { createDashboardRouter } from './dashboard.routes.js';

const user: SafeUser = {
  id: 'dashboard-user',
  fullName: 'Dashboard Owner',
  email: 'dashboard@example.test',
  accountStatus: 'ACTIVE',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

const authService: AuthService = {
  async register() { return user; },
  async login() { return { user, sessionToken: 'dashboard-session', expiresAt: new Date('2026-12-01T00:00:00.000Z') }; },
  async logout() {},
  async getUserFromSession(token) { return token === 'dashboard-session' ? user : null; },
};

function app() {
  const server = express();
  server.use(assignRequestId);
  server.use('/api/dashboard', createDashboardRouter(authService));
  server.use(errorHandler);
  return server;
}

beforeEach(() => {
  vi.clearAllMocks();
  db.ownerFindUnique.mockResolvedValue({ id: 'dashboard-owner' });
  db.diaryEntryCount.mockResolvedValue(4);
  db.beneficiaryCount.mockResolvedValue(2);
  db.accessPolicyCount.mockResolvedValue(1);
  db.auditLogCount.mockResolvedValue(3);
  db.diaryEntryFindMany.mockResolvedValue([{
    id: 'persisted-entry',
    title: 'A saved memory',
    category: 'Family',
    originalContent: 'Persisted content.',
    normalizedContent: null,
    entryDate: new Date('2026-11-30T00:00:00.000Z'),
    status: 'PRESERVED',
    _count: { media: 1 },
  }]);
  db.auditLogFindMany.mockResolvedValue([{
    id: 'activity-1',
    action: 'DIARY_ENTRY_CREATED',
    resourceType: 'DIARY_ENTRY',
    resourceId: 'persisted-entry',
    result: 'ALLOWED',
    createdAt: new Date('2026-11-30T00:00:00.000Z'),
  }]);
});

describe('GET /api/dashboard', () => {
  it('returns owner-scoped persisted dashboard data', async () => {
    const response = await request(app())
      .get('/api/dashboard')
      .set('Cookie', 'alaala_session=dashboard-session')
      .expect(200);

    expect(response.body.data.stats).toEqual({
      entryCount: 4,
      beneficiaryCount: 2,
      activePolicyCount: 1,
      recentActivityCount: 3,
    });
    expect(response.body.data.recentEntries[0]).toMatchObject({
      id: 'persisted-entry',
      content: 'Persisted content.',
      preview: 'Persisted content.',
      mediaCount: 1,
    });
    expect(db.ownerFindUnique).toHaveBeenCalledWith({ where: { userId: user.id } });
    expect(db.diaryEntryFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ownerId: 'dashboard-owner', status: { not: 'DELETED' } },
    }));
    expect(db.auditLogFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ownerId: 'dashboard-owner' },
    }));
  });

  it('returns a request-ID-correlated diagnostic for Prisma schema errors', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    db.ownerFindUnique.mockRejectedValue(Object.assign(new Error('Missing owner column.'), {
      code: 'P2022',
      clientVersion: '6.19.3',
      meta: { modelName: 'Owner', column: 'owners.finalizedEntryCount' },
    }));

    try {
      const response = await request(app())
        .get('/api/dashboard')
        .set('Cookie', 'alaala_session=dashboard-session')
        .expect(500);
      const record = JSON.parse(String(log.mock.calls[0]?.[0]));

      expect(response.body.error.requestId).toBe(response.headers['x-request-id']);
      expect(record).toMatchObject({
        requestId: response.body.error.requestId,
        route: 'GET /api/dashboard',
        error: {
          code: 'P2022',
          meta: { modelName: 'Owner', column: 'owners.finalizedEntryCount' },
        },
      });
    } finally {
      log.mockRestore();
    }
  });

  it('rejects unauthenticated requests', async () => {
    await request(app()).get('/api/dashboard').expect(401);
    expect(db.ownerFindUnique).not.toHaveBeenCalled();
  });
});
