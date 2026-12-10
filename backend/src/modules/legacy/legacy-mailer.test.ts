import { afterEach, describe, expect, it, vi } from 'vitest';
const smtpMocks = vi.hoisted(() => ({ sendMail: vi.fn(), createTransport: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: smtpMocks.createTransport } }));
import { environment } from '../../config/environment.js';
import { legacyMailer, MailDeliveryError, validateMailConfiguration } from './legacy-mailer.js';

const original = {
  mailMode: environment.MAIL_MODE,
  mailProvider: environment.MAIL_PROVIDER,
  gmailUser: environment.GMAIL_USER,
  gmailPassword: environment.GMAIL_APP_PASSWORD,
  smtpHost: environment.SMTP_HOST,
  smtpPort: environment.SMTP_PORT,
  smtpSecure: environment.SMTP_SECURE,
  smtpUser: environment.SMTP_USER,
  smtpPass: environment.SMTP_PASS,
  processGmailUser: process.env.GMAIL_USER,
  processGmailPassword: process.env.GMAIL_APP_PASSWORD,
};
const delivered = 'delivered@example.test';
function useGmail() {
  environment.MAIL_MODE = 'send';
  environment.MAIL_PROVIDER = 'gmail';
  environment.GMAIL_USER = 'mailer@example.test';
  environment.GMAIL_APP_PASSWORD = 'not-for-logs';
  process.env.GMAIL_USER = 'mailer@example.test';
  process.env.GMAIL_APP_PASSWORD = 'not-for-logs';
  smtpMocks.createTransport.mockReturnValue({ sendMail: smtpMocks.sendMail });
}

afterEach(() => {
  environment.MAIL_MODE = original.mailMode;
  environment.MAIL_PROVIDER = original.mailProvider;
  environment.GMAIL_USER = original.gmailUser;
  environment.GMAIL_APP_PASSWORD = original.gmailPassword;
  environment.SMTP_HOST = original.smtpHost;
  environment.SMTP_PORT = original.smtpPort;
  environment.SMTP_SECURE = original.smtpSecure;
  environment.SMTP_USER = original.smtpUser;
  environment.SMTP_PASS = original.smtpPass;
  if (original.processGmailUser === undefined) delete process.env.GMAIL_USER;
  else process.env.GMAIL_USER = original.processGmailUser;
  if (original.processGmailPassword === undefined) delete process.env.GMAIL_APP_PASSWORD;
  else process.env.GMAIL_APP_PASSWORD = original.processGmailPassword;
  smtpMocks.sendMail.mockReset();
  smtpMocks.createTransport.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SMTP mail provider', () => {
  function useSmtp() {
    environment.MAIL_MODE = 'send';
    environment.MAIL_PROVIDER = 'smtp';
    environment.SMTP_HOST = 'smtp.example.test';
    environment.SMTP_PORT = 587;
    environment.SMTP_SECURE = 'false';
    environment.SMTP_USER = 'mailer@example.test';
    environment.SMTP_PASS = 'not-for-logs';
    smtpMocks.createTransport.mockReturnValue({ sendMail: smtpMocks.sendMail });
  }
  const input = { template: 'invitation' as const, email: 'external@gmail.test', subject: 'Invite', preheader: '', heading: 'Invite', body: 'Welcome', idempotencyKey: 'outbox-1' };

  it('sends rendered mail through a pooled transport', async () => {
    useSmtp();
    smtpMocks.sendMail.mockResolvedValue({ messageId: 'message-1' });
    await expect(legacyMailer.send(input)).resolves.toEqual({ sent: true });
    expect(smtpMocks.createTransport).toHaveBeenCalledWith(expect.objectContaining({ pool: true, connectionTimeout: 10_000, socketTimeout: 10_000, auth: { user: 'mailer@example.test', pass: 'not-for-logs' } }));
    expect(smtpMocks.sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: input.email, subject: input.subject, text: expect.stringContaining('Welcome') }));
  });

  it('requires all SMTP settings at startup and names missing variables only', () => {
    expect(() => validateMailConfiguration({ ...environment, MAIL_PROVIDER: 'smtp', SMTP_HOST: undefined, SMTP_PORT: undefined, SMTP_SECURE: undefined, SMTP_USER: undefined, SMTP_PASS: undefined })).toThrow('SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS');
  });

  it('classifies SMTP authentication failure as permanent without exposing credentials', async () => {
    useSmtp();
    smtpMocks.sendMail.mockRejectedValue(Object.assign(new Error('sensitive details'), { code: 'EAUTH' }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(legacyMailer.send(input)).rejects.toMatchObject({ kind: 'permanent', status: 401 });
    expect(log.mock.calls.flat().join(' ')).not.toContain('not-for-logs');
  });

  it('classifies rejected recipients as permanent invalid address', async () => {
    useSmtp();
    smtpMocks.sendMail.mockRejectedValue(Object.assign(new Error('address rejected'), { responseCode: 550, command: 'RCPT TO' }));
    await expect(legacyMailer.send(input)).rejects.toMatchObject({ kind: 'permanent', status: 422 });
  });

  it('classifies a connection timeout as temporary and logs the port guidance once', async () => {
    useSmtp();
    smtpMocks.sendMail.mockRejectedValue(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT', command: 'CONN' }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(legacyMailer.send(input)).rejects.toMatchObject({ kind: 'transient' });
    expect(log.mock.calls.flat().filter((line) => String(line).includes('Outbound SMTP ports'))).toHaveLength(1);
  });

  it('allows a retry with the same outbox idempotency key after a transient failure', async () => {
    useSmtp();
    smtpMocks.sendMail.mockRejectedValueOnce(Object.assign(new Error(), { code: 'ECONNREFUSED' })).mockResolvedValueOnce({ messageId: 'ok' });
    await expect(legacyMailer.send(input)).rejects.toMatchObject({ kind: 'transient' });
    await expect(legacyMailer.send(input)).resolves.toEqual({ sent: true });
    expect(smtpMocks.sendMail).toHaveBeenCalledTimes(2);
  });
});

describe('Gmail mail provider', () => {
  const input = { template: 'invitation' as const, email: delivered, subject: 'Invite', preheader: '', heading: 'Invite', body: 'Welcome', idempotencyKey: 'outbox-1' };

  it('sends rendered mail through the shared Gmail transport', async () => {
    useGmail();
    smtpMocks.sendMail.mockResolvedValue({ messageId: 'message-1' });
    await expect(legacyMailer.send(input)).resolves.toEqual({ sent: true });
    expect(smtpMocks.createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: 'smtp.gmail.com', port: 587, secure: false, auth: { user: 'mailer@example.test', pass: 'not-for-logs' },
    }));
    expect(smtpMocks.sendMail).toHaveBeenCalledWith(expect.objectContaining({
      from: '"MemoSphere" <mailer@example.test>', to: delivered, subject: input.subject, text: expect.stringContaining('Welcome'),
    }));
  });

  it('requires Gmail credentials and does not expose their values', () => {
    expect(() => validateMailConfiguration({ ...environment, MAIL_PROVIDER: 'gmail', GMAIL_USER: undefined, GMAIL_APP_PASSWORD: undefined })).toThrow('GMAIL_USER and GMAIL_APP_PASSWORD');
  });

  it('logs the real transport error and rethrows a safe delivery failure', async () => {
    useGmail();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    smtpMocks.sendMail.mockRejectedValue(Object.assign(new Error('authentication failed'), { code: 'EAUTH' }));
    await expect(legacyMailer.send(input)).rejects.toMatchObject({ kind: 'permanent', status: 401 });
    expect(log.mock.calls.flat().join(' ')).toContain('authentication failed');
    expect(log.mock.calls.flat().join(' ')).toContain('EAUTH');
  });

  it('log mode skips delivery and masks links in output', async () => {
    useGmail();
    environment.MAIL_MODE = 'log';
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const result = await legacyMailer.sendBeneficiaryInvite({ email: delivered, beneficiaryName: 'Test User', ownerName: 'Test Owner', verifyUrl: 'https://example.test/verify?token=secret', declineUrl: 'https://example.test/decline?token=secret' });
    expect(result).toEqual({ sent: false });
    expect(smtpMocks.sendMail).not.toHaveBeenCalled();
    expect(String(log.mock.calls[0]?.[0])).not.toContain('token=secret');
  });
});
