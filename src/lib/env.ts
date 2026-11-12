import 'server-only';

// Server-side configuration, read once. Public pages must not need any of it:
// they render from src/content and never touch the database.

const DEV_SESSION_SECRET = 'development-only-session-secret-do-not-use-in-production-000';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. Add it to the environment (see .env.example), or run the site with "npm run dev", which sets it for you.`,
    );
  }
  return value;
}

export const isProduction = process.env.NODE_ENV === 'production';

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

export function databaseUrl(): string {
  return required('DATABASE_URL');
}

export function sessionSecret(): string {
  const value = process.env.SESSION_SECRET;
  if (value && value.length >= 32) return value;
  if (isProduction) {
    throw new Error('SESSION_SECRET must be set to at least 32 random characters in production.');
  }
  return value || DEV_SESSION_SECRET;
}

export function ipHashSalt(): string {
  return process.env.IP_HASH_SALT || `ip:${sessionSecret()}`;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
  from: string;
}

/** Null when email is not configured: notifications are then recorded as not sent. */
export function smtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST;
  const from = process.env.MAIL_FROM;
  if (!host || !from) return null;
  return {
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || undefined,
    password: process.env.SMTP_PASSWORD || undefined,
    from,
  };
}

export function ownerNotifyEmail(): string | null {
  return process.env.OWNER_NOTIFY_EMAIL || null;
}
