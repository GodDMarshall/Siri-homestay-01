import 'server-only';
import nodemailer from 'nodemailer';
import { smtpConfig, type SmtpConfig } from '@/lib/env';

// Outgoing email. The site runs perfectly well without it: when SMTP_HOST and
// MAIL_FROM are not set, getMailer() says so and the dispatcher records each
// message as "not sent" instead of failing.

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface SendResult {
  /** The Message-ID the mail server was given. */
  messageId: string;
}

/** A way to send one message. The dispatcher depends on this, not on nodemailer. */
export interface Mailer {
  /** The From address, as configured. */
  readonly from: string;
  send(message: OutgoingEmail): Promise<SendResult>;
  close(): void;
}

export type MailerState =
  | { configured: true; mailer: Mailer }
  | {
      configured: false;
      /** Why, in words for the dashboard. */
      reason: string;
    };

export const NOT_CONFIGURED_REASON =
  'Email is not set up: SMTP_HOST and MAIL_FROM are not set. Messages are recorded but not sent.';

// A slow or silent mail server must not hold work up for minutes.
const CONNECTION_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 20_000;

/** Builds a mailer for the given SMTP settings. */
export function createMailer(config: SmtpConfig): Mailer {
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user && config.password ? { user: config.user, pass: config.password } : undefined,
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: CONNECTION_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
  });
  return {
    from: config.from,
    async send(message) {
      const info = await transport.sendMail({
        from: config.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        headers: {
          // These are notices, not conversation: ask auto-responders to stay quiet.
          'Auto-Submitted': 'auto-generated',
          'X-Auto-Response-Suppress': 'All',
        },
      });
      if (info.accepted.length === 0) {
        throw new Error(`The mail server did not accept the recipient: ${info.response}`);
      }
      return { messageId: info.messageId };
    },
    close() {
      transport.close();
    },
  };
}

/**
 * The mailer for the configured SMTP server, or a clear "not configured" state.
 * A new one is built per call: each connects when it sends and holds nothing
 * open afterwards.
 */
export function getMailer(): MailerState {
  const config = smtpConfig();
  if (!config) return { configured: false, reason: NOT_CONFIGURED_REASON };
  return { configured: true, mailer: createMailer(config) };
}

export interface EmailStatus {
  configured: boolean;
  /** The From address when configured. */
  from: string | null;
  /** The mail server's host name when configured. Never the user name or password. */
  host: string | null;
  note: string;
}

/** What the dashboard may show about email. No credentials. */
export function emailStatus(): EmailStatus {
  const config = smtpConfig();
  if (!config) {
    return { configured: false, from: null, host: null, note: NOT_CONFIGURED_REASON };
  }
  return {
    configured: true,
    from: config.from,
    host: config.host,
    note: `Messages are sent through ${config.host} as ${config.from}.`,
  };
}
