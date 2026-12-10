import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { environment } from '../../config/environment.js';
import { prisma } from '../../config/prisma.js';
import { ResourceNotFound, UnauthorizedError, InputValidationError, ServiceUnavailableError } from '../../exceptions/index.js';
import { verifySameOrigin } from '../../middleware/csrfOrigin.js';
import { createRateLimiter } from '../../middleware/rateLimiter.js';
import { createNotification } from '../../utils/notifications.js';
import { legacyMailer } from './legacy-mailer.js';
import { appUrl } from '../../utils/app-url.js';
import { legacyEntryScopeWhere, policyIsReleased } from './legacy-access.js';
import { signedCloudinaryUrl, verifyCloudinaryAsset } from '../diary/cloudinary.js';

export const beneficiaryCookieName = 'memosphere_beneficiary_session';
const idleMs = 60 * 60_000;
const maxSessionMs = 8 * 60 * 60_000;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const normalizeEmail = (value: string) => value.trim().toLowerCase();
const emailSchema = z.string().trim().email().max(255);
const codeSchema = z.object({ email: emailSchema, code: z.string().regex(/^\d{6}$/) }).strict();
const googleSchema = z.object({ code: z.string().min(20).max(10_000) }).strict();

function codeHash(email: string, code: string) {
  const secret = environment.BENEFICIARY_AUTH_SECRET;
  if (!secret) throw new Error('BENEFICIARY_AUTH_SECRET is not configured.');
  return createHmac('sha256', secret).update(`${email}:${code}`).digest('hex');
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a, 'hex'); const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

function cookieToken(request: Parameters<RequestHandler>[0]) {
  try {
    const piece = request.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${beneficiaryCookieName}=`));
    return piece ? decodeURIComponent(piece.slice(beneficiaryCookieName.length + 1)) : undefined;
  } catch { return undefined; }
}

function setBeneficiaryCookie(response: Parameters<RequestHandler>[1], token: string, expiresAt: Date) {
  response.cookie(beneficiaryCookieName, token, {
    httpOnly: true, secure: environment.NODE_ENV === 'production', sameSite: environment.AUTH_COOKIE_SAMESITE,
    path: '/api/trusted-access', expires: expiresAt,
  });
}

function clearBeneficiaryCookie(response: Parameters<RequestHandler>[1]) {
  response.clearCookie(beneficiaryCookieName, {
    httpOnly: true, secure: environment.NODE_ENV === 'production', sameSite: environment.AUTH_COOKIE_SAMESITE,
    path: '/api/trusted-access',
  });
}

function hashIp(ip: string | undefined) { return ip ? digest(ip) : null; }

export function createBeneficiarySessionAuth() : RequestHandler {
  return async (request, response, next) => {
    try {
      const raw = cookieToken(request);
      if (!raw) throw new UnauthorizedError('Sign in to continue.');
      const session = await prisma.beneficiarySession.findUnique({ where: { tokenHash: digest(raw) } });
      const now = new Date();
      const absoluteExpiry = session ? new Date(session.createdAt.getTime() + maxSessionMs) : now;
      if (!session || session.expiresAt <= now || absoluteExpiry <= now) {
        if (session) await prisma.beneficiarySession.deleteMany({ where: { id: session.id } });
        clearBeneficiaryCookie(response);
        throw new UnauthorizedError('Sign in to continue.');
      }
      const expiresAt = new Date(Math.min(now.getTime() + idleMs, absoluteExpiry.getTime()));
      const touched = await prisma.beneficiarySession.updateMany({ where: { id: session.id, expiresAt: { gt: now } }, data: { expiresAt } });
      if (touched.count !== 1) { clearBeneficiaryCookie(response); throw new UnauthorizedError('Sign in to continue.'); }
      request.trustedBeneficiaryEmail = session.email;
      request.trustedBeneficiarySessionId = session.id;
      request.trustedBeneficiaryRole = 'BENEFICIARY';
      setBeneficiaryCookie(response, raw, expiresAt);
      next();
    } catch (error) { next(error); }
  };
}

type GooglePayload = { email?: string; email_verified?: boolean; exp?: number; iss?: string };
export async function verifyGoogleCredential(credential: string): Promise<GooglePayload | null> {
  if (!environment.BENEFICIARY_GOOGLE_LOGIN_ENABLED || !environment.GOOGLE_CLIENT_ID || !environment.GOOGLE_CLIENT_SECRET) return null;
  const redirectUri = new URL(environment.FRONTEND_URL).origin;
  const client = new OAuth2Client(environment.GOOGLE_CLIENT_ID, environment.GOOGLE_CLIENT_SECRET, redirectUri);
  const exchanged = await client.getToken({ code: credential, redirect_uri: redirectUri });
  if (!exchanged.tokens.id_token) return null;
  const ticket = await client.verifyIdToken({ idToken: exchanged.tokens.id_token, audience: environment.GOOGLE_CLIENT_ID });
  const payload = ticket.getPayload();
  if (!payload || !payload.email || payload.email_verified !== true || !payload.exp || payload.exp * 1000 <= Date.now() || !['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss ?? '')) return null;
  return payload;
}

async function hasEligiblePolicy(email: string) {
  return prisma.beneficiary.findFirst({
    where: { email, status: { notIn: ['REMOVED', 'DECLINED', 'REVOKED'] }, owner: { user: { email: { not: email } } }, legacyPolicies: { some: { status: { notIn: ['DRAFT', 'REVOKED', 'EXPIRED'] }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } } },
    select: { id: true },
  });
}

async function newSession(email: string, request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) {
  const raw = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + idleMs);
  const session = await prisma.beneficiarySession.create({ data: { email, tokenHash: digest(raw), expiresAt, ipHash: hashIp(request.ip) } });
  const relationships = await prisma.beneficiary.findMany({ where: { email, status: { in: ['ACCEPTED', 'VERIFIED'] } }, select: { ownerId: true } });
  await Promise.all(relationships.map((relationship) => prisma.legacyAuditLog.create({ data: { ownerId: relationship.ownerId, actorType: 'beneficiary', actorId: session.id, action: 'TRUSTED_SESSION_CREATED', metadata: { sessionId: session.id, emailHash: digest(email) } } })));
  setBeneficiaryCookie(response, raw, expiresAt);
  return session;
}

const sendIpLimit = createRateLimiter({ windowMs: 60 * 60_000, max: 5 });
const resendCooldownSeconds = 60;
const sendCooldownLimit = createRateLimiter({ windowMs: resendCooldownSeconds * 1000, max: 1, key: (req) => digest(typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : 'invalid') });
const sendEmailLimit = createRateLimiter({ windowMs: 60 * 60_000, max: 5, key: (req) => digest(typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : 'invalid') });
const verifyIpLimit = createRateLimiter({ windowMs: 60 * 60_000, max: 30 });
const verifyEmailLimit = createRateLimiter({ windowMs: 60 * 60_000, max: 10, key: (req) => digest(typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : 'invalid') });
const genericSent = { success: true, data: { message: 'If this email can access a shared policy, we sent a sign-in code.' } };

async function livePolicy(policyId: string, email: string) {
  const policy = await prisma.legacyPolicy.findFirst({
    where: { id: policyId, beneficiary: { email, status: { in: ['ACCEPTED', 'VERIFIED'] }, owner: { user: { email: { not: email } } } } },
    include: { beneficiary: { select: { id: true, email: true, fullName: true, status: true } }, owner: { select: { id: true, userId: true, displayName: true, user: { select: { email: true } } } }, entryLinks: { select: { entryId: true } }, resources: { select: { resourceType: true, resourceId: true } } },
  });
  const now = new Date();
  if (!policy || policy.beneficiary.email.toLowerCase() !== email || !policyIsReleased(policy, now) || policy.releasedAt! > now || (policy.releaseAt && policy.releaseAt > now)) throw new ResourceNotFound('Shared memories not found.');
  return policy;
}

async function notifyFirstPolicyAccess(input: { ownerId: string; ownerUserId: string; ownerEmail: string; policyId: string; policyName: string; sessionId: string; email: string }) {
  const dedupeKey = `trusted-access:${input.sessionId}:${input.policyId}`;
  const existing = await prisma.legacyAuditLog.findFirst({ where: { ownerId: input.ownerId, policyId: input.policyId, action: 'TRUSTED_SESSION_FIRST_ACCESS', actorId: input.sessionId }, select: { id: true } });
  if (existing) return;
  await prisma.legacyAuditLog.create({ data: { ownerId: input.ownerId, policyId: input.policyId, actorType: 'beneficiary', actorId: input.sessionId, action: 'TRUSTED_SESSION_FIRST_ACCESS', metadata: { sessionId: input.sessionId, emailHash: digest(input.email) } } });
  await createNotification({ userId: input.ownerUserId, type: 'SECURITY', title: 'A beneficiary opened shared memories', body: `A trusted beneficiary accessed “${input.policyName}”.`, link: '/legacy-policy', dedupeKey });
  if (environment.MAIL_MODE === 'send') {
    try { await legacyMailer.send({ template: 'owner_warning', email: input.ownerEmail, subject: 'A beneficiary viewed shared MemoSphere memories', preheader: 'A shared legacy policy was opened.', heading: 'A beneficiary accessed shared memories', body: `A trusted beneficiary accessed “${input.policyName}”.`, actionUrl: appUrl('/legacy-policy'), actionLabel: 'Review shared policy', idempotencyKey: dedupeKey }); }
    catch (error) {
      const errorCode = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
      console.error(JSON.stringify({ level: 'error', event: 'trusted_access_owner_email_failed', errorMessage: error instanceof Error ? error.message : String(error), errorCode }));
    }
  }
}

export function createTrustedAccessRouter() {
  const router = Router();
  const auth = createBeneficiarySessionAuth();
  const genericAuth = { success: false, error: { code: 'AUTHENTICATION_FAILED', message: 'The sign-in details could not be verified.' } };

  router.post('/email-code', verifySameOrigin, sendIpLimit, sendCooldownLimit, sendEmailLimit, async (request, response, next) => {
    const started = Date.now();
    try {
      const parsed = emailSchema.safeParse(request.body?.email);
      if (!parsed.success) throw new InputValidationError('Enter a valid email address.');
      const email = normalizeEmail(parsed.data);
      response.setHeader('Retry-After', resendCooldownSeconds);
      if (environment.MAIL_MODE === 'log' || environment.MAIL_PROVIDER === 'log') {
        throw new ServiceUnavailableError('Email delivery is disabled. Configure a mail provider and set MAIL_MODE=send.');
      }
      try {
        if (!environment.BENEFICIARY_AUTH_SECRET) throw new Error('Beneficiary auth is not configured.');
        const code = String(randomInt(100000, 1_000_000));
        const expiresAt = new Date(Date.now() + 10 * 60_000);
        await prisma.beneficiaryLoginCode.updateMany({ where: { email, usedAt: null }, data: { usedAt: new Date() } });
        await prisma.beneficiaryLoginCode.create({ data: { email, codeHash: codeHash(email, code), expiresAt } });
        try {
          const delivery = await legacyMailer.send({ template: 'trusted_access', email, subject: 'Your MemoSphere trusted access code', preheader: 'Your sign-in code expires in 10 minutes.', heading: 'Your MemoSphere trusted access code', body: `Your one-time verification code is ${code}. Enter it to sign in to MemoSphere Trusted Access and view memories shared with you. The code expires in 10 minutes.`, idempotencyKey: `trusted-code:${digest(`${email}:${code}`)}` });
          if (!delivery.sent) throw new Error('Email provider did not accept the message.');
        } catch {
          await prisma.beneficiaryLoginCode.updateMany({ where: { email, codeHash: codeHash(email, code), usedAt: null }, data: { usedAt: new Date() } });
          throw new ServiceUnavailableError('We could not send a sign-in code right now. Please try again later.');
        }
      } catch (error) {
        console.error(JSON.stringify({ level: 'error', requestId: response.locals.requestId ?? 'unassigned', operation: 'trusted_email_code' }));
        if (error instanceof ServiceUnavailableError) throw error;
        throw new ServiceUnavailableError('We could not send a sign-in code right now. Please try again later.');
      }
      const waitMs = 250 - (Date.now() - started);
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      response.status(200).json({ ...genericSent, data: { ...genericSent.data, retryAfterSeconds: resendCooldownSeconds } });
    } catch (error) { next(error); }
  });

  router.post('/verify-code', verifySameOrigin, verifyIpLimit, verifyEmailLimit, async (request, response, next) => {
    try {
      const parsed = codeSchema.safeParse(request.body);
      if (!parsed.success) { response.status(401).json(genericAuth); return; }
      const email = normalizeEmail(parsed.data.email);
      const code = await prisma.beneficiaryLoginCode.findFirst({ where: { email, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
      if (!code || code.usedAt || code.expiresAt <= new Date() || code.attempts >= 5) { response.status(401).json(genericAuth); return; }
      const claimed = await prisma.beneficiaryLoginCode.updateMany({ where: { id: code.id, usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: 5 } }, data: { attempts: { increment: 1 } } });
      if (claimed.count !== 1 || !safeEqual(codeHash(email, parsed.data.code), code.codeHash)) { response.status(401).json(genericAuth); return; }
      const consumed = await prisma.beneficiaryLoginCode.updateMany({ where: { id: code.id, usedAt: null }, data: { usedAt: new Date() } });
      if (consumed.count !== 1 || !(await hasEligiblePolicy(email))) { response.status(401).json(genericAuth); return; }
      const session = await newSession(email, request, response);
      response.json({ success: true, data: { email: session.email } });
    } catch (error) { next(error); }
  });

  router.post('/google', verifySameOrigin, verifyIpLimit, async (request, response, next) => {
    try {
      if (request.get('x-requested-with') !== 'XmlHttpRequest') { response.status(403).json({ success: false, error: { message: 'The sign-in request could not be verified.' } }); return; }
      if (!environment.BENEFICIARY_GOOGLE_LOGIN_ENABLED || !environment.GOOGLE_CLIENT_ID || !environment.GOOGLE_CLIENT_SECRET) { response.status(404).json({ success: false, error: { message: 'Google sign-in is unavailable.' } }); return; }
      const parsed = googleSchema.safeParse(request.body);
      if (!parsed.success) { response.status(401).json(genericAuth); return; }
      const identity = await verifyGoogleCredential(parsed.data.code);
      const email = identity?.email ? normalizeEmail(identity.email) : '';
      if (!identity || !email || !(await hasEligiblePolicy(email))) { response.status(401).json(genericAuth); return; }
      const session = await newSession(email, request, response);
      response.json({ success: true, data: { email: session.email } });
    } catch { response.status(401).json(genericAuth); }
  });

  router.post('/invitations/verify', verifySameOrigin, createRateLimiter({ windowMs: 60 * 60_000, max: 20 }), async (request, response, next) => {
    try {
      const parsed = z.object({ token: z.string().min(20).max(200) }).strict().safeParse(request.body);
      if (!parsed.success) throw new ResourceNotFound('Invitation link is invalid or expired.');
      const tokenHash = digest(parsed.data.token); const now = new Date();
      const invitation = await prisma.beneficiary.findFirst({ where: { invitationTokenHash: tokenHash, invitationUsedAt: null, invitationExpiresAt: { gt: now }, status: 'INVITED' }, include: { owner: { select: { displayName: true } } } });
      if (!invitation) throw new ResourceNotFound('Invitation link is invalid or expired.');
      const claimed = await prisma.beneficiary.updateMany({ where: { id: invitation.id, status: 'INVITED', invitationTokenHash: tokenHash, invitationUsedAt: null, invitationExpiresAt: { gt: now } }, data: { status: 'VERIFIED', verifiedAt: now, invitationUsedAt: now, invitationTokenHash: null } });
      if (claimed.count !== 1) throw new ResourceNotFound('Invitation link is invalid or expired.');
      await prisma.legacyAuditLog.create({ data: { ownerId: invitation.ownerId, actorType: 'beneficiary', action: 'BENEFICIARY_INVITATION_VERIFIED', metadata: { beneficiaryId: invitation.id }, ipHash: hashIp(request.ip) } });
      response.json({ success: true, data: { status: 'VERIFIED' } });
    } catch (error) { next(error); }
  });

  router.use(auth);
  router.get('/me', (request, response) => response.json({ success: true, data: { email: request.trustedBeneficiaryEmail, role: request.trustedBeneficiaryRole } }));
  router.post('/logout', verifySameOrigin, async (request, response, next) => {
    try {
      const raw = cookieToken(request);
      if (raw) await prisma.beneficiarySession.deleteMany({ where: { tokenHash: digest(raw) } });
      clearBeneficiaryCookie(response);
      response.json({ success: true, data: { message: 'Signed out.' } });
    } catch (error) { next(error); }
  });

  router.get('/policies', async (request, response, next) => {
    try {
      const relationships = await prisma.beneficiary.findMany({
        where: { email: request.trustedBeneficiaryEmail!, status: { in: ['ACCEPTED', 'VERIFIED'] }, owner: { user: { email: { not: request.trustedBeneficiaryEmail! } } } },
        include: { owner: { select: { displayName: true } }, legacyPolicies: { where: { status: { notIn: ['DRAFT', 'REVOKED', 'EXPIRED'] }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, orderBy: { updatedAt: 'desc' } } },
      });
      const policies = relationships.flatMap((beneficiary) => beneficiary.legacyPolicies.map((policy) => ({
        id: policy.id, ownerName: beneficiary.owner.displayName, name: policy.name,
        status: policyIsReleased(policy) && policy.releasedAt! <= new Date() && (!policy.releaseAt || policy.releaseAt <= new Date()) ? 'RELEASED' as const : 'WAITING' as const,
      })));
      response.json({ success: true, data: { policies } });
    } catch (error) { next(error); }
  });

  router.get('/policies/:policyId/entries', async (request, response, next) => {
    try {
      const policy = await livePolicy(request.params.policyId!, request.trustedBeneficiaryEmail!);
      const entries = await prisma.diaryEntry.findMany({ where: { ownerId: policy.ownerId, ...legacyEntryScopeWhere(policy) }, orderBy: { entryDate: 'desc' }, take: 200, select: { id: true, title: true, category: true, entryDate: true, emotion: true, originalContent: true, normalizedContent: true } });
      await prisma.legacyAuditLog.create({ data: { ownerId: policy.ownerId, policyId: policy.id, actorType: 'beneficiary', actorId: request.trustedBeneficiarySessionId!, action: 'TRUSTED_POLICY_LIST_ACCESSED', metadata: { sessionId: request.trustedBeneficiarySessionId } } });
      await notifyFirstPolicyAccess({ ownerId: policy.ownerId, ownerUserId: policy.owner.userId, ownerEmail: policy.owner.user.email, policyId: policy.id, policyName: policy.name, sessionId: request.trustedBeneficiarySessionId!, email: request.trustedBeneficiaryEmail! });
      response.json({ success: true, data: { policy: { id: policy.id, name: policy.name, ownerName: policy.owner.displayName }, entries: entries.map((entry) => ({ id: entry.id, title: entry.title, category: entry.category, entryDate: entry.entryDate, emotion: entry.emotion, preview: (entry.normalizedContent ?? entry.originalContent).split(/\r?\n/, 1)[0]?.slice(0, 220) ?? '' })) } });
    } catch (error) { next(error); }
  });

  router.get('/policies/:policyId/entries/:entryId', async (request, response, next) => {
    try {
      const policy = await livePolicy(request.params.policyId!, request.trustedBeneficiaryEmail!);
      const entry = await prisma.diaryEntry.findFirst({ where: { id: request.params.entryId, ownerId: policy.ownerId, ...legacyEntryScopeWhere(policy) }, select: { id: true, title: true, category: true, entryDate: true, emotion: true, originalContent: true, normalizedContent: true, photos: { orderBy: { position: 'asc' }, select: { id: true, altText: true, cloudinaryPublicId: true } } } });
      if (!entry) throw new ResourceNotFound('Shared memory not found.');
      await prisma.legacyAuditLog.create({ data: { ownerId: policy.ownerId, policyId: policy.id, actorType: 'beneficiary', actorId: request.trustedBeneficiarySessionId!, action: 'TRUSTED_ENTRY_ACCESSED', metadata: { sessionId: request.trustedBeneficiarySessionId, entryId: entry.id } } });
      await notifyFirstPolicyAccess({ ownerId: policy.ownerId, ownerUserId: policy.owner.userId, ownerEmail: policy.owner.user.email, policyId: policy.id, policyName: policy.name, sessionId: request.trustedBeneficiarySessionId!, email: request.trustedBeneficiaryEmail! });
      const playlistIds = policy.resources.filter((resource) => resource.resourceType === 'PLAYLIST').map((resource) => resource.resourceId);
      const playlists = playlistIds.length ? await prisma.userPlaylist.findMany({ where: { ownerId: policy.ownerId, id: { in: playlistIds } }, select: { id: true, title: true, kind: true, youtubePlaylistId: true, youtubeVideoId: true } }) : [];
      const photos = await Promise.all(entry.photos.map(async (photo) => {
        await verifyCloudinaryAsset(policy.owner.userId, photo.cloudinaryPublicId);
        return { id: photo.id, altText: photo.altText, thumbnailUrl: signedCloudinaryUrl(photo.cloudinaryPublicId, 'c_fill,w_480,h_480,q_auto,f_auto'), fullUrl: signedCloudinaryUrl(photo.cloudinaryPublicId, 'c_limit,w_2000,h_2000,q_auto,f_auto') };
      }));
      response.json({ success: true, data: { entry: { id: entry.id, title: entry.title, category: entry.category, entryDate: entry.entryDate, emotion: entry.emotion, content: entry.normalizedContent ?? entry.originalContent, photos }, videos: playlists.map((item) => ({ id: item.id, title: item.title, url: item.kind === 'video' ? `https://www.youtube.com/watch?v=${encodeURIComponent(item.youtubeVideoId ?? '')}` : `https://www.youtube.com/playlist?list=${encodeURIComponent(item.youtubePlaylistId ?? '')}` })) } });
    } catch (error) { next(error); }
  });
  return router;
}
