import express from 'express';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  beneficiaryFindFirst: vi.fn(), beneficiaryFindMany: vi.fn(), codeFindFirst: vi.fn(), codeCreate: vi.fn(), codeUpdateMany: vi.fn(),
  sessionCreate: vi.fn(), sessionFindUnique: vi.fn(), sessionUpdateMany: vi.fn(), sessionDeleteMany: vi.fn(),
  policyFindFirst: vi.fn(), entryFindMany: vi.fn(), entryFindFirst: vi.fn(), playlistFindMany: vi.fn(),
  auditFindFirst: vi.fn(), auditCreate: vi.fn(), notification: vi.fn(), googleVerify: vi.fn(), mailSend: vi.fn(),
}));
vi.mock('../../config/prisma.js', () => ({ prisma: {
  beneficiary: { findFirst: mocks.beneficiaryFindFirst, findMany: mocks.beneficiaryFindMany },
  beneficiaryLoginCode: { findFirst: mocks.codeFindFirst, create: mocks.codeCreate, updateMany: mocks.codeUpdateMany },
  beneficiarySession: { create: mocks.sessionCreate, findUnique: mocks.sessionFindUnique, updateMany: mocks.sessionUpdateMany, deleteMany: mocks.sessionDeleteMany },
  legacyPolicy: { findFirst: mocks.policyFindFirst },
  diaryEntry: { findMany: mocks.entryFindMany, findFirst: mocks.entryFindFirst },
  userPlaylist: { findMany: mocks.playlistFindMany },
  legacyAuditLog: { findFirst: mocks.auditFindFirst, create: mocks.auditCreate },
} }));
vi.mock('../../utils/notifications.js', () => ({ createNotification: mocks.notification }));
vi.mock('../diary/cloudinary.js', () => ({ signedCloudinaryUrl: vi.fn(() => 'https://signed.example/photo'), verifyCloudinaryAsset: vi.fn().mockResolvedValue({}) }));
vi.mock('./legacy-mailer.js', () => ({ legacyMailer: { send: mocks.mailSend } }));
vi.mock('google-auth-library', () => ({ OAuth2Client: class { getToken(...args: unknown[]) { return mocks.googleVerify('exchange', ...args); } verifyIdToken(...args: unknown[]) { return mocks.googleVerify(...args); } } }));

import { createTrustedAccessRouter, verifyGoogleCredential } from './trusted-access.routes.js';
import { environment } from '../../config/environment.js';
import { authenticateUser } from '../../middleware/authenticateUser.js';
import { errorHandler } from '../../middleware/errorHandler.js';
import type { AuthService, SafeUser } from '../auth/auth.types.js';

const email = 'guest@example.test';
const secret = 'trusted-test-auth-secret-more-than-32-chars';
const ownerUser: SafeUser = { id: 'owner-user', fullName: 'Owner', email: 'owner@example.test', accountStatus: 'ACTIVE', createdAt: new Date() };
const auth: AuthService = {
  async register() { return ownerUser; }, async login() { return { user: ownerUser, sessionToken: 'owner-session', expiresAt: new Date(Date.now() + 60_000) }; },
  async logout() {}, async getUserFromSession(token) { return token === 'owner-session' ? ownerUser : null; },
};
const policy = () => ({
  id: 'policy-1', ownerId: 'owner-1', name: 'Family memories', status: 'RELEASED', releasedAt: new Date(Date.now() - 1000), expiresAt: null,
  scopeType: 'categories', scopeCategories: ['Family'], scopeDateFrom: null, scopeDateTo: null, excludedEntryIds: ['private-entry'], entryLinks: [],
  resources: [], beneficiary: { id: 'beneficiary-1', email, fullName: 'Guest', status: 'VERIFIED' },
  owner: { id: 'owner-1', userId: 'owner-user', displayName: 'Owner', user: { email: 'owner@example.test' } },
});
function app() {
  const server = express(); server.set('trust proxy', true); server.use(express.json());
  server.use('/api/trusted-access', createTrustedAccessRouter());
  server.get('/api/owner-probe', authenticateUser(auth), (_req, res) => res.json({ ok: true }));
  server.use(errorHandler);
  return server;
}
function codeHash(code: string) { return createHmac('sha256', secret).update(`${email}:${code}`).digest('hex'); }

beforeEach(() => {
  vi.clearAllMocks();
  environment.BENEFICIARY_AUTH_SECRET = secret;
  environment.MAIL_MODE = 'send'; environment.MAIL_PROVIDER = 'smtp'; environment.NODE_ENV = 'test';
  environment.BENEFICIARY_GOOGLE_LOGIN_ENABLED = true; environment.GOOGLE_CLIENT_ID = 'trusted-client.apps.googleusercontent.com';
  environment.GOOGLE_CLIENT_SECRET = 'trusted-secret';
  mocks.beneficiaryFindFirst.mockResolvedValue({ id: 'beneficiary-1' });
  mocks.beneficiaryFindMany.mockResolvedValue([{ ownerId: 'owner-1' }]);
  mocks.codeFindFirst.mockResolvedValue(null); mocks.codeCreate.mockResolvedValue({ id: 'code-1' }); mocks.codeUpdateMany.mockResolvedValue({ count: 1 });
  mocks.sessionCreate.mockImplementation(({ data }) => Promise.resolve({ id: 'session-1', email: data.email, createdAt: new Date(), expiresAt: data.expiresAt }));
  mocks.sessionFindUnique.mockResolvedValue(null); mocks.sessionUpdateMany.mockResolvedValue({ count: 1 }); mocks.sessionDeleteMany.mockResolvedValue({ count: 1 });
  mocks.policyFindFirst.mockResolvedValue(policy()); mocks.entryFindMany.mockResolvedValue([]); mocks.entryFindFirst.mockResolvedValue(null); mocks.playlistFindMany.mockResolvedValue([]);
  mocks.auditFindFirst.mockResolvedValue(null); mocks.auditCreate.mockResolvedValue({}); mocks.notification.mockResolvedValue(null); mocks.mailSend.mockResolvedValue({ sent: true });
});
afterEach(() => vi.restoreAllMocks());

describe('trusted beneficiary access', () => {
  it('keeps email-code requests neutral, stores only an HMAC hash, and awaits provider acceptance', async () => {
    const server = app();
    const known = await request(server).post('/api/trusted-access/email-code').set('X-Forwarded-For', '198.51.100.10').send({ email }).expect(200);
    const unknown = await request(server).post('/api/trusted-access/email-code').set('X-Forwarded-For', '198.51.100.10').send({ email: 'nobody@example.test' }).expect(200);
    expect(known.body).toEqual(unknown.body);
    expect(known.body.data.retryAfterSeconds).toBe(60);
    expect(known.headers['retry-after']).toBe('60');
    expect(mocks.codeCreate.mock.calls[0]?.[0].data.codeHash).toMatch(/^[a-f0-9]{64}$/);
    expect(mocks.codeCreate.mock.calls[0]?.[0].data.codeHash).not.toBe('123456');
    expect(mocks.mailSend).toHaveBeenCalledTimes(2);
    expect(mocks.mailSend.mock.calls[0]?.[0]).toMatchObject({ template: 'trusted_access', email });
    expect(mocks.mailSend.mock.calls[1]?.[0]).toMatchObject({ template: 'trusted_access', email: 'nobody@example.test' });
    expect(mocks.mailSend.mock.calls[0]?.[0].body).toMatch(/\b\d{6}\b/);
    expect(JSON.stringify(known.body)).not.toMatch(/\b\d{6}\b/);
  });

  it('does not grant access to an email without an eligible shared policy, even with a valid code', async () => {
    mocks.codeFindFirst.mockResolvedValue({ id: 'code-1', email, codeHash: codeHash('123456'), attempts: 0, expiresAt: new Date(Date.now() + 600_000), usedAt: null });
    mocks.beneficiaryFindFirst.mockResolvedValueOnce(null);
    await request(app()).post('/api/trusted-access/verify-code').send({ email, code: '123456' }).expect(401);
    expect(mocks.sessionCreate).not.toHaveBeenCalled();
  });

  it('invalidates the pending code and returns an error when mail delivery fails', async () => {
    const server = app();
    mocks.mailSend.mockRejectedValueOnce(Object.assign(new Error('private SMTP diagnostics'), { code: 'EAUTH' }));
    const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await request(server).post('/api/trusted-access/email-code').set('X-Forwarded-For', '198.51.100.11').send({ email: 'otp-failure@example.test' }).expect(503);
    expect(response.body.error.message).toContain('could not send a sign-in code');
    expect(mocks.codeUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ usedAt: null }), data: { usedAt: expect.any(Date) } }));
    const generatedCode = String(mocks.mailSend.mock.calls[0]?.[0].body).match(/\b(\d{6})\b/)?.[1];
    expect(generatedCode).toBeDefined();
    expect(diagnostic.mock.calls.flat().join(' ')).not.toContain(generatedCode);
  });

  it('does not log or persist OTPs when email delivery is disabled', async () => {
    environment.MAIL_MODE = 'log';
    const diagnostic = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const response = await request(app()).post('/api/trusted-access/email-code').set('X-Forwarded-For', '198.51.100.12').send({ email: 'otp-log@example.test' }).expect(503);
    expect(response.body.error.message).toContain('Email delivery is disabled');
    expect(mocks.codeCreate).not.toHaveBeenCalled();
    expect(diagnostic.mock.calls.flat().join(' ')).not.toMatch(/\b\d{6}\b/);
  });

  it('enforces the server resend cooldown and returns the remaining time', async () => {
    const server = app();
    const resendEmail = 'cooldown@example.test';
    await request(server).post('/api/trusted-access/email-code').set('X-Forwarded-For', '198.51.100.13').send({ email: resendEmail }).expect(200);
    const tooSoon = await request(server).post('/api/trusted-access/email-code').set('X-Forwarded-For', '198.51.100.13').send({ email: resendEmail }).expect(429);
    expect(Number(tooSoon.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(tooSoon.headers['retry-after'])).toBeLessThanOrEqual(60);
    expect(mocks.mailSend).toHaveBeenCalledTimes(1);
  });

  it('allows resend after cooldown and replaces the prior code', async () => {
    const server = app();
    const resendEmail = 'cooldown-expired@example.test';
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    await request(server).post('/api/trusted-access/email-code').set('X-Forwarded-For', '198.51.100.14').send({ email: resendEmail }).expect(200);
    clock.mockReturnValue(now + 60_001);
    await request(server).post('/api/trusted-access/email-code').set('X-Forwarded-For', '198.51.100.14').send({ email: resendEmail }).expect(200);
    expect(mocks.mailSend).toHaveBeenCalledTimes(2);
    expect(mocks.codeCreate).toHaveBeenCalledTimes(2);
    expect(mocks.codeUpdateMany).toHaveBeenCalledTimes(2);
    clock.mockRestore();
  });

  it('rejects wrong, expired, and exhausted codes without creating sessions', async () => {
    mocks.codeFindFirst.mockResolvedValue({ id: 'code-1', email, codeHash: codeHash('123456'), attempts: 0, expiresAt: new Date(Date.now() + 600_000), usedAt: null });
    const server = app();
    await request(server).post('/api/trusted-access/verify-code').send({ email, code: '654321' }).expect(401);
    expect(mocks.codeUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { attempts: { increment: 1 } } }));
    expect(mocks.sessionCreate).not.toHaveBeenCalled();
    mocks.codeFindFirst.mockResolvedValueOnce({ id: 'expired', email, codeHash: codeHash('123456'), attempts: 0, expiresAt: new Date(Date.now() - 1), usedAt: null });
    await request(server).post('/api/trusted-access/verify-code').send({ email, code: '123456' }).expect(401);
    mocks.codeFindFirst.mockResolvedValueOnce({ id: 'locked', email, codeHash: codeHash('123456'), attempts: 5, expiresAt: new Date(Date.now() + 600_000), usedAt: null });
    await request(server).post('/api/trusted-access/verify-code').send({ email, code: '123456' }).expect(401);
  });

  it('cannot reuse a code after it has been consumed', async () => {
    mocks.codeFindFirst.mockResolvedValue({ id: 'used-code', email, codeHash: codeHash('123456'), attempts: 0, expiresAt: new Date(Date.now() + 600_000), usedAt: new Date() });
    await request(app()).post('/api/trusted-access/verify-code').send({ email, code: '123456' }).expect(401);
    expect(mocks.sessionCreate).not.toHaveBeenCalled();
  });

  it('issues its own cookie and does not authenticate an owner API with that cookie', async () => {
    mocks.codeFindFirst.mockResolvedValue({ id: 'code-1', email, codeHash: codeHash('123456'), attempts: 0, expiresAt: new Date(Date.now() + 600_000), usedAt: null });
    const server = app();
    const login = await request(server).post('/api/trusted-access/verify-code').send({ email, code: '123456' }).expect(200);
    const cookie = login.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toContain('memosphere_beneficiary_session=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).not.toContain('alaala_session=');
    await request(server).get('/api/owner-probe').set('Cookie', cookie).expect(401);
  });

  it('verifies mocked Google claims against the configured audience and verified email', async () => {
    mocks.googleVerify.mockImplementation((...args: unknown[]) => args[0] === 'exchange' ? { tokens: { id_token: 'verified-id-token' } } : { getPayload: () => ({ email, email_verified: true, exp: Math.floor(Date.now() / 1000) + 300, iss: 'https://accounts.google.com' }) });
    await expect(verifyGoogleCredential('valid-auth-code')).resolves.toMatchObject({ email, email_verified: true });
    expect(mocks.googleVerify).toHaveBeenCalledWith({ idToken: 'verified-id-token', audience: environment.GOOGLE_CLIENT_ID });
    mocks.googleVerify.mockImplementation((...args: unknown[]) => args[0] === 'exchange' ? { tokens: { id_token: 'unverified-id-token' } } : { getPayload: () => ({ email, email_verified: false, exp: Math.floor(Date.now() / 1000) + 300, iss: 'accounts.google.com' }) });
    await expect(verifyGoogleCredential('invalid-email-auth-code')).resolves.toBeNull();
  });

  it('enforces scope, exclusion and current released status on each portal read', async () => {
    mocks.entryFindMany.mockResolvedValue([{ id: 'entry-1', title: 'A memory', category: 'Family', entryDate: new Date(), emotion: 'JOY', normalizedContent: 'First line\nRest', originalContent: 'Original' }]);
    const server = app();
    mocks.codeFindFirst.mockResolvedValue({ id: 'code-1', email, codeHash: codeHash('123456'), attempts: 0, expiresAt: new Date(Date.now() + 600_000), usedAt: null });
    const authResult = await request(server).post('/api/trusted-access/verify-code').send({ email, code: '123456' });
    const cookie = authResult.headers['set-cookie']?.[0] ?? '';
    mocks.sessionFindUnique.mockResolvedValue({ id: 'session-1', email, expiresAt: new Date(Date.now() + 3_600_000), createdAt: new Date() });
    const result = await request(server).get('/api/trusted-access/policies/policy-1/entries').set('Cookie', cookie).expect(200);
    expect(result.body.data.entries[0].preview).toBe('First line');
    expect(mocks.entryFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'PRESERVED', neverShare: false, category: { in: ['Family'] }, id: { notIn: ['private-entry'] } }) }));
    expect(mocks.auditCreate).toHaveBeenCalled(); expect(mocks.notification).toHaveBeenCalled();
    mocks.policyFindFirst.mockResolvedValue({ ...policy(), status: 'REVOKED' });
    await request(server).get('/api/trusted-access/policies/policy-1/entries').set('Cookie', cookie).expect(404);
  });

  it('does not expose any mutating memory endpoint', async () => {
    const server = app();
    mocks.sessionFindUnique.mockResolvedValue({ id: 'session-1', email, expiresAt: new Date(Date.now() + 3_600_000), createdAt: new Date() });
    await request(server).post('/api/trusted-access/policies/policy-1/entries').set('Cookie', 'memosphere_beneficiary_session=opaque').send({ content: 'change' }).expect(404);
    expect(mocks.entryFindFirst).not.toHaveBeenCalled();
  });
});
