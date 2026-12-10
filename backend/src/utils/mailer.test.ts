import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ sendMail: vi.fn(), createTransport: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: mocks.createTransport } }));

let sendMail: typeof import('./mailer.js').sendMail;

const originalUser = process.env.GMAIL_USER;
const originalPassword = process.env.GMAIL_APP_PASSWORD;

afterEach(() => {
  if (originalUser === undefined) delete process.env.GMAIL_USER;
  else process.env.GMAIL_USER = originalUser;
  if (originalPassword === undefined) delete process.env.GMAIL_APP_PASSWORD;
  else process.env.GMAIL_APP_PASSWORD = originalPassword;
  mocks.sendMail.mockReset();
  mocks.createTransport.mockReset();
  vi.restoreAllMocks();
});

beforeEach(async () => {
  vi.resetModules();
  ({ sendMail } = await import('./mailer.js'));
});

describe('shared Gmail mail utility', () => {
  it('creates one Gmail SMTP transporter and reuses it across messages', async () => {
    process.env.GMAIL_USER = 'memo@example.test';
    process.env.GMAIL_APP_PASSWORD = 'test-app-password';
    mocks.createTransport.mockReturnValue({ sendMail: mocks.sendMail });
    mocks.sendMail.mockResolvedValue({});

    await sendMail({ to: 'first@example.test', subject: 'First', html: '<p>First</p>', text: 'First' });
    await sendMail({ to: 'second@example.test', subject: 'Second', html: '<p>Second</p>', text: 'Second' });

    expect(mocks.createTransport).toHaveBeenCalledOnce();
    expect(mocks.createTransport).toHaveBeenCalledWith({
      host: 'smtp.gmail.com', port: 587, secure: false,
      auth: { user: 'memo@example.test', pass: 'test-app-password' },
    });
    expect(mocks.sendMail).toHaveBeenNthCalledWith(1, expect.objectContaining({ from: '"MemoSphere" <memo@example.test>', to: 'first@example.test' }));
    expect(mocks.sendMail).toHaveBeenNthCalledWith(2, expect.objectContaining({ to: 'second@example.test' }));
  });

  it('names missing Gmail settings and does not create a transport', async () => {
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;

    await expect(sendMail({ to: 'first@example.test', subject: 'Test', html: '', text: '' }))
      .rejects.toThrow('Gmail mail delivery requires GMAIL_USER and GMAIL_APP_PASSWORD to be configured.');
    expect(mocks.createTransport).not.toHaveBeenCalled();
  });

  it('logs the original error message and code, then rethrows the same error', async () => {
    process.env.GMAIL_USER = 'memo@example.test';
    process.env.GMAIL_APP_PASSWORD = 'test-app-password';
    mocks.createTransport.mockReturnValue({ sendMail: mocks.sendMail });
    const error = Object.assign(new Error('SMTP authentication failed'), { code: 'EAUTH' });
    mocks.sendMail.mockRejectedValue(error);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(sendMail({ to: 'first@example.test', subject: 'Test', html: '', text: '' })).rejects.toBe(error);
    expect(log.mock.calls.flat().join(' ')).toContain('SMTP authentication failed');
    expect(log.mock.calls.flat().join(' ')).toContain('EAUTH');
  });
});
