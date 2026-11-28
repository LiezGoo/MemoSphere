declare module 'nodemailer' {
  type SmtpTransportOptions = {
    host?: string;
    port?: number;
    secure?: boolean;
    pool?: boolean;
    connectionTimeout?: number;
    greetingTimeout?: number;
    socketTimeout?: number;
    auth?: { user?: string; pass?: string };
  };

  type MailOptions = {
    from?: string | { name: string; address: string };
    to: string;
    subject: string;
    html: string;
    text: string;
    replyTo?: string;
  };

  type Transporter = { sendMail(options: MailOptions): Promise<unknown> };

  const nodemailer: { createTransport(options: SmtpTransportOptions): Transporter };
  export default nodemailer;
}
