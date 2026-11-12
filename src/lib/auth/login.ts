import 'server-only';
import { recordAudit } from '@/lib/audit';
import { db } from '@/lib/db';
import { throttleKey, UNKNOWN_ADDRESS_KEY } from '@/lib/security/ip';
import { consume, refund, resetRateLimit, type RateLimitRule } from '@/lib/security/rate-limit';
import { hashPassword, passwordNeedsRehash, verifyAgainstDummy, verifyPassword } from './password';
import { actorFor, findAdminCredentials, normaliseEmail, type AdminUser } from './users';

// Signing in to the dashboard.
//
// Two throttles, both on app.rate_limit_hits, both counting failed attempts:
//   * per address: failures from one address hash, whatever email was tried;
//   * per account: failures for one email, whether or not an account with that
//     email exists. A successful sign-in clears them.
// Each attempt is counted before the password is looked at and the count is
// given back on success, so attempts made at the same instant cannot all slip
// under a limit.
//
// The account throttle is what decides a lock-out. For an account that exists
// it is mirrored into admin_users.failed_login_count and locked_until (which
// ends at the same moment as the throttle window), so the dashboard can show
// it and the lock holds even if the counters are cleared.
//
// Nothing in the answer, its wording or its timing depends on whether the email
// belongs to an account: an unknown email, a wrong password and a deactivated
// user all get the same reply after the same amount of hashing work, and both
// kinds of email are locked after the same number of failures for the same time.

/** Failed attempts allowed per email in one window before sign-in is refused. */
export const MAX_FAILED_LOGINS = 5;
const ACCOUNT_RULE: RateLimitRule = { limit: MAX_FAILED_LOGINS, windowSeconds: 15 * 60 };
const ADDRESS_RULE: RateLimitRule = { limit: 20, windowSeconds: 15 * 60 };

const ACCOUNT_BUCKET = 'login:account';
const ADDRESS_BUCKET = 'login:address';

const MAX_EMAIL_LENGTH = 254;

const INVALID_MESSAGE = 'That email and password do not match. Check both and try again.';

export type LoginResult =
  | { ok: true; admin: AdminUser }
  | {
      ok: false;
      /** `invalid`: wrong email or password. `throttled`: too many attempts, wait. */
      reason: 'invalid' | 'throttled';
      /** Safe to show as it is. */
      message: string;
      retryAfterSeconds?: number;
    };

function throttled(retryAfterSeconds: number): LoginResult {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return {
    ok: false,
    reason: 'throttled',
    message: `Too many sign-in attempts. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`,
    retryAfterSeconds,
  };
}

const VISITOR = { kind: 'public', label: 'Sign-in page' } as const;

/**
 * Checks an email and password. `ipHash` is the salted hash from
 * `requestIpHash()`, or null when the address is unknown.
 *
 * On success the caller starts the session (`startSession(result.admin)`); this
 * function does not touch cookies. Every outcome is written to the audit log.
 */
export async function authenticate(
  email: string,
  password: string,
  ipHash: string | null,
  now: Date = new Date(),
): Promise<LoginResult> {
  const normalisedEmail = normaliseEmail(email);
  // Nothing to look up: answered at once, the same for everyone, and not counted.
  if (normalisedEmail === '' || normalisedEmail.length > MAX_EMAIL_LENGTH || password === '') {
    return { ok: false, reason: 'invalid', message: INVALID_MESSAGE };
  }

  const sql = db();
  const accountKey = throttleKey('login-account', normalisedEmail);
  const addressKey = ipHash ?? UNKNOWN_ADDRESS_KEY;

  const address = await consume(ADDRESS_BUCKET, addressKey, ADDRESS_RULE, now);
  if (!address.allowed) {
    // One entry per window, not one per request: a flood must not fill the log.
    if (address.count === address.limit + 1) {
      await recordAudit(sql, {
        actor: VISITOR,
        action: 'auth.login_throttled',
        entityType: 'admin_user',
        summary: 'Sign-in attempts from one address were paused: too many in a short time.',
        ipHash,
      });
    }
    return throttled(address.retryAfterSeconds);
  }

  const credentials = await findAdminCredentials(normalisedEmail);
  const user = credentials?.admin ?? null;

  const attempt = await consume(ACCOUNT_BUCKET, accountKey, ACCOUNT_RULE, now);
  const lockedOnRow = user?.lockedUntil ? user.lockedUntil.getTime() > now.getTime() : false;
  if (!attempt.allowed || lockedOnRow) {
    const waitSeconds = attempt.allowed
      ? Math.ceil(((user?.lockedUntil?.getTime() ?? now.getTime()) - now.getTime()) / 1000)
      : attempt.retryAfterSeconds;
    return throttled(Math.max(1, waitSeconds));
  }

  const passwordMatches = credentials
    ? await verifyPassword(password, credentials.passwordHash)
    : await verifyAgainstDummy(password);

  if (credentials && user && user.isActive && passwordMatches) {
    const newHash = passwordNeedsRehash(credentials.passwordHash)
      ? await hashPassword(password)
      : null;
    await sql.begin(async (tx) => {
      await tx`
        update app.admin_users
           set failed_login_count = 0,
               locked_until = null,
               last_login_at = ${now},
               password_hash = coalesce(${newHash}, password_hash)
         where id = ${user.id}
      `;
      await recordAudit(tx, {
        actor: actorFor(user),
        action: 'auth.login',
        entityType: 'admin_user',
        entityId: user.id,
        summary: `${user.displayName} signed in.`,
        ipHash,
      });
    });
    await resetRateLimit(ACCOUNT_BUCKET, accountKey);
    await refund(ADDRESS_BUCKET, addressKey, ADDRESS_RULE, now);
    return {
      ok: true,
      admin: { ...user, failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
    };
  }

  const reachedLimit = attempt.count >= ACCOUNT_RULE.limit;
  await sql.begin(async (tx) => {
    if (user) {
      await tx`
        update app.admin_users
           set failed_login_count = failed_login_count + 1,
               locked_until = ${reachedLimit ? attempt.resetAt : null}
         where id = ${user.id}
      `;
    }
    await recordAudit(tx, {
      actor: VISITOR,
      action: 'auth.login_failed',
      entityType: 'admin_user',
      entityId: user?.id ?? null,
      // The email typed for an unknown account is not recorded: people paste
      // passwords into the wrong field.
      summary: !user
        ? 'Failed sign-in: no dashboard user has the email that was entered.'
        : !user.isActive
          ? `Failed sign-in for ${user.email}: the user is deactivated.`
          : `Failed sign-in for ${user.email}: wrong password.`,
      ipHash,
    });
    if (reachedLimit) {
      await recordAudit(tx, {
        actor: { kind: 'system', label: 'Sign-in protection' },
        action: 'auth.lockout',
        entityType: 'admin_user',
        entityId: user?.id ?? null,
        summary: user
          ? `Sign-in for ${user.email} is paused until ${attempt.resetAt.toISOString()} after ${ACCOUNT_RULE.limit} failed attempts.`
          : `Sign-in for an unknown email is paused until ${attempt.resetAt.toISOString()} after ${ACCOUNT_RULE.limit} failed attempts.`,
        ipHash,
      });
    }
  });
  return { ok: false, reason: 'invalid', message: INVALID_MESSAGE };
}

/** Writes the audit entry for a sign-out. The caller clears the cookie with `endSession()`. */
export async function recordSignOut(admin: AdminUser, ipHash: string | null): Promise<void> {
  await recordAudit(db(), {
    actor: actorFor(admin),
    action: 'auth.logout',
    entityType: 'admin_user',
    entityId: admin.id,
    summary: `${admin.displayName} signed out.`,
    ipHash,
  });
}
