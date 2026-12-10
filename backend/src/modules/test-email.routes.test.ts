import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock('../utils/mailer.js', () => ({ sendMail: mocks.sendMail }));
vi.mock('./legacy/legacy-jobs.js', () => ({ verifyCronSecret: (provided: string | undefined) => provided === 'test-secret' }));

import { createTestEmailRouter } from './test-email.routes.js';

const app = () => express().use(express.json()).use(createTestEmailRouter());

beforeEach(() => {
  vi.clearAllMocks();
});

describe('protected test email endpoint', () => {
  it('requires the cron secret', async () => {
    await request(app()).post('/').send({ to: 'recipient@example.test' }).expect(401);
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it('rejects invalid recipient addresses', async () => {
    await request(app()).post('/').set('x-cron-secret', 'test-secret').send({ to: 'invalid' }).expect(422);
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it('sends a test message to the requested address', async () => {
    mocks.sendMail.mockResolvedValue({});
    const response = await request(app()).post('/').set('x-cron-secret', 'test-secret').send({ to: 'recipient@example.test' }).expect(200);
    expect(response.body.data.message).toBe('Test email sent.');
    expect(mocks.sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'recipient@example.test',
      subject: 'MemoSphere mail configuration test',
    }));
  });

  it('returns a friendly error when delivery fails', async () => {
    mocks.sendMail.mockRejectedValueOnce(Object.assign(new Error('SMTP failure'), { code: 'EAUTH' }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await request(app()).post('/').set('x-cron-secret', 'test-secret').send({ to: 'recipient@example.test' }).expect(503);
    expect(response.body.error).toMatchObject({ code: 'TEST_EMAIL_FAILED' });
    expect(log.mock.calls.flat().join(' ')).toContain('SMTP failure');
  });
});
