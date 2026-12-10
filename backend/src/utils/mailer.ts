import nodemailer from 'nodemailer';

export type SendMailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
};

let transporter: ReturnType<typeof nodemailer.createTransport> | undefined;

function getTransporter() {
  const user = process.env.GMAIL_USER?.trim();
  const password = process.env.GMAIL_APP_PASSWORD?.trim();
  const missing = [!user ? 'GMAIL_USER' : '', !password ? 'GMAIL_APP_PASSWORD' : ''].filter(Boolean);
  if (missing.length) throw new Error(`Gmail mail delivery requires ${missing.join(' and ')} to be configured.`);

  transporter ??= nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    auth: { user, pass: password },
  });
  return { transporter, user };
}

export async function sendMail({ to, subject, html, text, replyTo }: SendMailInput) {
  try {
    const { transporter: mailTransporter, user } = getTransporter();
    return await mailTransporter.sendMail({
      from: `"MemoSphere" <${user}>`,
      to,
      subject,
      html,
      text,
      ...(replyTo ? { replyTo } : {}),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    console.error(JSON.stringify({ level: 'error', event: 'gmail_mail_delivery_failed', errorMessage: detail, errorCode: code }));
    throw error;
  }
}
