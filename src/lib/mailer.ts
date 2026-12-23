import { config } from './config.js';

/**
 * Transactional mail abstraction.
 *
 * ⚠️ The only transport today is the DEV-ONLY console transport: it logs the
 * message (including action links) to stdout and keeps it in memory. It does
 * NOT deliver email. A real provider (SMTP / Resend / SES / …) must be
 * implemented behind this interface and selected via MAIL_TRANSPORT before
 * production launch; config.ts refuses to boot in production on the console
 * transport unless ALLOW_CONSOLE_MAILER=true is set explicitly. Nothing in
 * the codebase pretends mail was delivered when it was only logged.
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

export const mailer: Mailer = new ConsoleMailer();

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
