import { Router } from 'express';
import { z } from 'zod';
import { sendMail } from '../utils/mailer.js';
import { verifyCronSecret } from './legacy/legacy-jobs.js';

const testEmailSchema = z.object({ to: z.string().email().max(255) }).strict();

export function createTestEmailRouter() {
  const router = Router();
  router.post('/', async (request, response) => {
    if (!verifyCronSecret(request.get('x-cron-secret'))) {
      response.status(401).json({ success: false, error: { message: 'Unauthorized.' } });
      return;
    }
    const parsed = testEmailSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(422).json({ success: false, error: { code: 'INVALID_TEST_EMAIL', message: 'Enter a valid recipient email address.' } });
      return;
    }
    try {
      await sendMail({
        to: parsed.data.to,
        subject: 'MemoSphere mail configuration test',
        html: '<p>Your MemoSphere Gmail SMTP setup is working.</p>',
        text: 'Your MemoSphere Gmail SMTP setup is working.',
      });
      response.json({ success: true, data: { message: 'Test email sent.' } });
    } catch (error) {
      const errorCode = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
      console.error(JSON.stringify({ level: 'error', event: 'test_email_delivery_failed', errorMessage: error instanceof Error ? error.message : String(error), errorCode }));
      response.status(503).json({ success: false, error: { code: 'TEST_EMAIL_FAILED', message: 'The test email could not be sent. Check the server mail settings and try again.' } });
    }
  });
  return router;
}
