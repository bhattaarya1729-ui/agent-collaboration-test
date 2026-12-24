import nodemailer, { type Transporter } from 'nodemailer';
import { config } from './config.js';

/**
 * Transactional mail abstraction.
 *
 * Transports (Stage 5): `smtp` (nodemailer, MAIL_TRANSPORT=smtp +
 * SMTP_HOST/PORT/SECURE/USER/PASS) delivers real email; `console` is
 * DEV-ONLY — it logs the message (including action links) and keeps it
 * in memory, delivering nothing. config.ts refuses to boot in
 * production on the console transport unless ALLOW_CONSOLE_MAILER=true
 * is set explicitly. Nothing pretends mail was delivered when logged.
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** Messages captured by the console transport (dev/test inspection only). */
export const sentMail: MailMessage[] = [];

class ConsoleMailer implements Mailer {
  async send(message: MailMessage): Promise<void> {
    sentMail.push(message);
    // Dev-only: the action link is in the body so local flows are testable.
    console.log(
      `[dev-mail] from=${config.MAIL_FROM} to=${message.to} subject=${JSON.stringify(message.subject)}\n${message.text}`,
    );
  }
}

/** SMTP transport via nodemailer. Transporter injectable for tests
 * (e.g. nodemailer jsonTransport — no live mail in tests). */
export class SmtpMailer implements Mailer {
  constructor(private readonly transporter: Transporter) {}

  async send(message: MailMessage): Promise<void> {
    await this.transporter.sendMail({
      from: config.MAIL_FROM,
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
  }
}

export function createSmtpMailer(): SmtpMailer {
  return new SmtpMailer(
    nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      ...(config.SMTP_USER
        ? { auth: { user: config.SMTP_USER, pass: config.SMTP_PASS ?? '' } }
        : {}),
    }),
  );
}

/** Resend HTTPS API transport. Preferred on hosts that block outbound
 * SMTP ports (e.g. Render free tier): plain HTTPS, no SMTP connection. */
export class ResendMailer implements Mailer {
  constructor(private readonly apiKey: string) {}

  async send(message: MailMessage): Promise<void> {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.MAIL_FROM,
        to: [message.to],
        subject: message.subject,
        text: message.text,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Resend API ${res.status}: ${detail.slice(0, 300)}`);
    }
  }
}

export const mailer: Mailer =
  config.MAIL_TRANSPORT === 'smtp'
    ? createSmtpMailer()
    : config.MAIL_TRANSPORT === 'resend'
      ? new ResendMailer(config.RESEND_API_KEY ?? config.SMTP_PASS ?? '')
      : new ConsoleMailer();

/** Fire-and-forget send: mail failure must not fail the API request. */
export async function sendMail(message: MailMessage): Promise<void> {
  try {
    await mailer.send(message);
  } catch (err) {
    console.error(`mail send failed to=${message.to} subject=${JSON.stringify(message.subject)}:`, err);
  }
}

export function verificationEmail(to: string, token: string): MailMessage {
  return {
    to,
    subject: 'Verify your email',
    text: `Verify your email address (link valid 24 hours):\n${config.APP_BASE_URL}/verify-email?token=${encodeURIComponent(token)}\nIf you did not create this account, ignore this message.`,
  };
}

export function passwordResetEmail(to: string, token: string): MailMessage {
  return {
    to,
    subject: 'Reset your password',
    text: `Reset your password (link valid 1 hour):\n${config.APP_BASE_URL}/reset-password?token=${encodeURIComponent(token)}\nIf you did not request this, ignore this message — your password is unchanged.`,
  };
}

export function invitationEmail(to: string, tenantName: string, role: string, token: string): MailMessage {
  return {
    to,
    subject: `You are invited to join ${tenantName}`,
    text: `You have been invited to join ${tenantName} as ${role} (link valid 7 days):\n${config.APP_BASE_URL}/invitations/accept?token=${encodeURIComponent(token)}\nIf you were not expecting this invitation, ignore this message.`,
  };
}
