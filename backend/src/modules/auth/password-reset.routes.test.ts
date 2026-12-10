import express from 'express';
import { createDecipheriv, createHash } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(), tokenFindUnique: vi.fn(), tokenUpdateMany: vi.fn(), tokenCreate: vi.fn(), tokenDeleteMany: vi.fn(),
  outboxCreate: vi.fn(), tx: vi.fn(), userUpdate: vi.fn(), sessionDeleteMany: vi.fn(), auditCreate: vi.fn(),
}));
vi.mock('../../config/prisma.js', () => ({ prisma: {
  user: { findUnique: db.userFindUnique, update: db.userUpdate },
  passwordResetToken: { findUnique: db.tokenFindUnique, updateMany: db.tokenUpdateMany, create: db.tokenCreate, deleteMany: db.tokenDeleteMany },
  emailOutbox: { create: db.outboxCreate }, authSession: { deleteMany: db.sessionDeleteMany }, legacyAuditLog: { create: db.auditCreate },
  $transaction: db.tx,
} }));
vi.mock('../../utils/notifications.js', () => ({ createNotification: vi.fn().mockResolvedValue(null) }));

import { createPasswordResetRouter } from './password-reset.routes.js';
import { hashPassword } from '../../utils/password.js';
import { environment } from '../../config/environment.js';

const app = () => express().use(express.json()).use(createPasswordResetRouter());
const user = { id: 'user-1', fullName: 'Sample User', email: 'sample@example.test', passwordHash: 'existing-hash', owner: { id: 'owner-1' } };
const originalUrls = { appUrl: environment.APP_URL, appBaseUrl: environment.APP_BASE_URL, frontendUrl: environment.FRONTEND_URL };

beforeEach(() => {
  vi.clearAllMocks();
  db.userFindUnique.mockResolvedValue(null);
  db.tokenFindUnique.mockResolvedValue(null);
  db.tokenUpdateMany.mockResolvedValue({ count: 1 });
  db.tokenCreate.mockResolvedValue({ id: 'token-row' });
  db.tokenDeleteMany.mockResolvedValue({ count: 1 });
  db.outboxCreate.mockResolvedValue({ id: 'outbox-1', idempotencyKey: 'reset-key' });
  db.userUpdate.mockResolvedValue({}); db.sessionDeleteMany.mockResolvedValue({ count: 1 }); db.auditCreate.mockResolvedValue({});
  db.tx.mockImplementation(async (callback) => callback({
    passwordResetToken: { updateMany: db.tokenUpdateMany, deleteMany: db.tokenDeleteMany },
    user: { update: db.userUpdate }, authSession: { deleteMany: db.sessionDeleteMany }, legacyAuditLog: { create: db.auditCreate },
  }));
});

afterEach(() => {
  environment.APP_URL = originalUrls.appUrl;
  environment.APP_BASE_URL = originalUrls.appBaseUrl;
  environment.FRONTEND_URL = originalUrls.frontendUrl;
});

describe('password reset routes', () => {
  it('returns the same neutral response for known and unknown emails and stores only a token hash', async () => {
    environment.RESET_TOKEN_ENCRYPTION_KEY = 'test-reset-encryption-key-at-least-32-characters';
    environment.APP_URL = 'https://memo.example.test';
    environment.APP_BASE_URL = undefined;
    environment.FRONTEND_URL = 'http://localhost:3000';
    db.userFindUnique.mockResolvedValueOnce(user).mockResolvedValueOnce(null);
    const server = app();
    const existing = await request(server).post('/forgot-password').set('Host', 'attacker.example').send({ email: user.email }).expect(200);
    const unknown = await request(server).post('/forgot-password').send({ email: 'absent@example.test' }).expect(200);
    expect(existing.body).toEqual(unknown.body);
    expect(db.tokenUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: user.id, usedAt: null } }));
    expect(existing.body.data.message).toContain('If an account exists');
    const saved = db.tokenCreate.mock.calls[0]?.[0].data as { tokenHash: string };
    expect(saved.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(saved)).not.toContain('reset-password#token=');
    expect(db.outboxCreate).toHaveBeenCalledOnce();
    const payload = db.outboxCreate.mock.calls[0]?.[0].data.payload as { encryptedLink: string };
    const [iv, tag, data] = payload.encryptedLink.split('.');
    const decipher = createDecipheriv('aes-256-gcm', createHash('sha256').update(environment.RESET_TOKEN_ENCRYPTION_KEY!).digest(), Buffer.from(iv!, 'hex'));
    decipher.setAuthTag(Buffer.from(tag!, 'hex'));
    const link = Buffer.concat([decipher.update(Buffer.from(data!, 'hex')), decipher.final()]).toString();
    expect(link).toMatch(/^https:\/\/memo\.example\.test\/reset-password#token=/);
    expect(link).not.toContain('attacker.example');
  });

  it('rejects expired and unknown tokens with the same generic reset error', async () => {
    db.tokenFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'old', userId: user.id, usedAt: null, expiresAt: new Date(Date.now() - 1000), user }).mockResolvedValueOnce({ id: 'used', userId: user.id, usedAt: new Date(), expiresAt: new Date(Date.now() + 60_000), user });
    const server = app();
    const unknown = await request(server).post('/reset-password').send({ token: 'x'.repeat(64), password: 'ValidPassword123' }).expect(400);
    const expired = await request(server).post('/reset-password').send({ token: 'y'.repeat(64), password: 'ValidPassword123' }).expect(400);
    const used = await request(server).post('/reset-password').send({ token: 'z'.repeat(64), password: 'ValidPassword123' }).expect(400);
    expect(unknown.body).toEqual(expired.body);
    expect(unknown.body).toEqual(used.body);
  });

  it('validates tokens without mutating them', async () => {
    db.tokenFindUnique.mockResolvedValue({ id: 'active', usedAt: null, expiresAt: new Date(Date.now() + 60_000) });
    const response = await request(app()).post('/reset-password/validate').send({ token: 'v'.repeat(64) }).expect(200);
    expect(response.body.data.valid).toBe(true);
    expect(db.tokenUpdateMany).not.toHaveBeenCalled();
    expect(db.tokenDeleteMany).not.toHaveBeenCalled();
  });

  it('enforces password rules and reuse, then revokes every session after a valid reset', async () => {
    const oldHash = await hashPassword('CurrentPassword1');
    db.tokenFindUnique.mockResolvedValue({ id: 'token-row', userId: user.id, usedAt: null, expiresAt: new Date(Date.now() + 60_000), user: { ...user, passwordHash: oldHash } });
    db.userFindUnique.mockResolvedValue({ email: user.email });
    const server = app();
    await request(server).post('/reset-password').send({ token: 'r'.repeat(64), password: 'weak' }).expect(422);
    await request(server).post('/reset-password').send({ token: 'r'.repeat(64), password: 'CurrentPassword1' }).expect(422);
    await request(server).post('/reset-password').send({ token: 'r'.repeat(64), password: 'NewPassword123' }).expect(200);
    expect(db.sessionDeleteMany).toHaveBeenCalledWith({ where: { userId: user.id } });
    expect(db.tokenDeleteMany).toHaveBeenCalledWith({ where: { userId: user.id, id: { not: 'token-row' } } });
    expect(db.auditCreate).toHaveBeenCalled();
    expect(db.outboxCreate).toHaveBeenCalled();
  });
});
