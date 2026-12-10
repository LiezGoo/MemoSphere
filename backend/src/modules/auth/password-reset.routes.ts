import { Router } from 'express';
import { createHash, randomBytes, createCipheriv } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { environment } from '../../config/environment.js';
import { createRateLimiter } from '../../middleware/rateLimiter.js';
import { InputValidationError } from '../../exceptions/index.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { createNotification } from '../../utils/notifications.js';
import { runLegacyJob } from '../legacy/legacy-jobs.js';
import { forgotPasswordSchema, resetPasswordSchema } from './auth.validation.js';
import { appUrl } from '../../utils/app-url.js';

const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const genericMessage = 'If an account exists for that email, we\'ve sent a link. It expires in 30 minutes.';
const limit = createRateLimiter({ windowMs: 60 * 60_000, max: 20 });
const emailLimit = createRateLimiter({ windowMs: 60 * 60_000, max: 5, key: (req) => `${req.ip ?? 'unknown'}:${typeof req.body?.email === 'string' ? digest(req.body.email.trim().toLowerCase()) : 'invalid'}` });
const invalid = () => ({ success: false, error: { code: 'INVALID_RESET_TOKEN', message: 'This reset link is invalid or expired.' } });

export function createPasswordResetRouter() {
  const router = Router();
  router.post('/forgot-password', limit, emailLimit, async (req, res, next) => {
    const started = Date.now();
    const requestId = res.locals.requestId;
    let stage = 'request_received';
    console.info(JSON.stringify({ level: 'info', event: 'password_reset_request_received', requestId }));
    try {
      const parsed = forgotPasswordSchema.safeParse(req.body);
      if (!parsed.success) throw new InputValidationError(parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
      try {
        stage = 'account_lookup';
        const user = await prisma.user.findUnique({ where: { email: parsed.data.email }, select: { id: true, email: true, fullName: true } });
        if (user) {
          const now = new Date();
          await prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } });
          const token = randomBytes(32).toString('hex');
          stage = 'token_generated';
          console.info(JSON.stringify({ level: 'info', event: 'password_reset_token_generated', requestId }));
          const expiresAt = new Date(now.getTime() + 30 * 60_000);
          await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: digest(token), expiresAt, requestIpHash: req.ip ? digest(req.ip) : null } });
          stage = 'token_saved';
          console.info(JSON.stringify({ level: 'info', event: 'password_reset_token_saved', requestId }));
          const resetUrl = appUrl(`/reset-password#token=${encodeURIComponent(token)}`);
          const key = environment.RESET_TOKEN_ENCRYPTION_KEY;
          if (!key) throw new Error('Password reset encryption key is not configured.');
          const iv = randomBytes(12);
          const cipher = createCipheriv('aes-256-gcm', createHash('sha256').update(key).digest(), iv);
          const ciphertext = Buffer.concat([cipher.update(resetUrl), cipher.final()]);
          const encryptedLink = `${iv.toString('hex')}.${cipher.getAuthTag().toString('hex')}.${ciphertext.toString('hex')}`;
          stage = 'email_queued';
          const outbox = await prisma.emailOutbox.create({ data: { toEmail: user.email, template: 'password_reset', payload: { encryptedLink, greeting: user.fullName.split(/\s+/)[0], requestId }, idempotencyKey: `password-reset:${digest(token)}` } });
          console.info(JSON.stringify({ level: 'info', event: 'password_reset_email_queued', requestId }));
          if (environment.NODE_ENV === 'development') {
            stage = 'email_dispatch';
            console.info(JSON.stringify({ level: 'info', event: 'password_reset_email_dispatch_started', requestId }));
            await runLegacyJob(new Date(), outbox.id);
          }
        }
      } catch (error) {
        if (error instanceof InputValidationError) throw error;
        const errorCode = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
        console.error(JSON.stringify({ level: 'error', event: 'password_reset_request_failed', requestId, stage, errorName: error instanceof Error ? error.name : typeof error, errorMessage: error instanceof Error ? error.message : String(error), errorCode }));
      }
      const remaining = 250 - (Date.now() - started);
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      res.status(200).json({ success: true, data: { message: genericMessage } });
    } catch (error) { next(error); }
  });
  router.post('/reset-password/validate', createRateLimiter({ windowMs: 60_000, max: 20 }), async (req, res) => {
    const parsed = z.object({ token: z.string().min(32).max(256) }).strict().safeParse(req.body);
    if (!parsed.success) { res.status(422).json({ success: false, error: { message: 'Invalid reset link.' } }); return; }
    const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash: digest(parsed.data.token) }, select: { id: true, expiresAt: true, usedAt: true } });
    res.json({ success: true, data: { valid: Boolean(row && !row.usedAt && row.expiresAt > new Date()) } });
  });
  router.post('/reset-password', createRateLimiter({ windowMs: 60_000, max: 10 }), async (req, res, next) => {
    try {
      const parsed = resetPasswordSchema.safeParse(req.body);
      if (!parsed.success) throw new InputValidationError(parsed.error.issues[0]?.message ?? 'Invalid password.');
      const { token, password } = parsed.data;
      const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash: digest(token) }, include: { user: { select: { id: true, passwordHash: true, owner: { select: { id: true } } } } } });
      if (!row || row.usedAt || row.expiresAt <= new Date()) { res.status(400).json(invalid()); return; }
      if (await verifyPassword(password, row.user.passwordHash)) throw new InputValidationError('Choose a password you have not used before.');
      await prisma.$transaction(async (tx) => {
        const claimed = await tx.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
        if (claimed.count !== 1) throw new Error('RESET_TOKEN_RACE');
        await tx.user.update({ where: { id: row.userId }, data: { passwordHash: await hashPassword(password) } });
        await tx.authSession.deleteMany({ where: { userId: row.userId } });
        await tx.passwordResetToken.deleteMany({ where: { userId: row.userId, id: { not: row.id } } });
        if (row.user.owner) await tx.legacyAuditLog.create({ data: { ownerId: row.user.owner.id, actorType: 'user', actorId: row.userId, action: 'PASSWORD_RESET', metadata: { method: 'email' }, ipHash: req.ip ? digest(req.ip) : null } });
      });
      await createNotification({ userId: row.userId, type: 'SECURITY', title: 'Your password was changed', body: 'Your MemoSphere password was changed. All other sessions were signed out.' }).catch(() => undefined);
      const user = await prisma.user.findUnique({ where: { id: row.userId }, select: { email: true } });
      if (user) await prisma.emailOutbox.create({ data: { toEmail: user.email, template: 'password_changed', payload: {}, idempotencyKey: `password-changed:${row.userId}:${row.id}` } });
      res.json({ success: true, data: { message: 'Password updated.' } });
    } catch (error) { if (error instanceof Error && error.message === 'RESET_TOKEN_RACE') { res.status(400).json(invalid()); return; } next(error); }
  });
  return router;
}
