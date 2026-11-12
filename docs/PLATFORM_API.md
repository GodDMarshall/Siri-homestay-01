# Platform services: reference

For whoever builds the dashboard and the enquiry form. This file describes what is in
`src/lib/auth`, `src/lib/security`, `src/lib/notify` and `src/lib/channels`, the two command-line
scripts for dashboard users, and `GET /api/health`. Every exported function is listed. The
contract these modules implement is `docs/ARCHITECTURE.md`, sections 7 and 8; the tables are
described in `docs/DATABASE.md`.

Contents: [1 Ground rules](#1-ground-rules) · [2 Recipes](#2-recipes) ·
[3 `src/lib/auth`](#3-srclibauth) · [4 `src/lib/security`](#4-srclibsecurity) ·
[5 `src/lib/notify`](#5-srclibnotify) · [6 `src/lib/channels`](#6-srclibchannels) ·
[7 Command-line scripts](#7-command-line-scripts) · [8 `GET /api/health`](#8-get-apihealth) ·
[9 What is written to the audit log](#9-what-is-written-to-the-audit-log) ·
[10 Things to know before going live](#10-things-to-know-before-going-live) ·
[11 Tests](#11-tests)

## 1. Ground rules

**Import each module by its own path.** There are no barrel files, because some modules need a live
request and some must stay importable in tests and scripts.

| Module                                                                                                                                                                                                                                               | Needs                                              | May be imported from                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `auth/guards`, `auth/session`, `security/request`                                                                                                                                                                                                    | a request (`next/headers`)                         | Server Components, Server Actions, Route Handlers. Not from scripts; in tests only with stand-ins (section 11) |
| `auth/login`, `auth/users`, `auth/session-check`, `auth/token`, `security/ip`, `security/rate-limit`, `notify/outbox`, `notify/queue`, `notify/dispatch`, `notify/email`, `channels/availability-provider`, `channels/registry`, `channels/sync-log` | the server (`server-only`); most need the database | any server code, and database tests                                                                            |
| `auth/access`, `notify/templates`, `channels/types`, `channels/date-only`, `channels/ical`, `channels/calendar-sync`, `channels/reconcile`                                                                                                           | nothing                                            | anywhere, unit tests included                                                                                  |
| `auth/password`                                                                                                                                                                                                                                      | Node (`node:crypto`)                               | server code, tests, and the `tsx` scripts. It deliberately has no `server-only` import                         |

**Who supplies the database connection.** Most functions use the connection pool themselves. A few
are meant to run inside _your_ transaction and take `sql` as their first argument, like
`recordAudit` does: pass `tx` inside `db().begin(...)` (or the booking code's `withTransaction`), or
`db()` when there is no transaction.

| Take `sql` first                                                                                             | Why                                                                              |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `enqueueNotification`, `queueEnquiryNotifications`, `queueReservationConfirmed`, `queueReservationCancelled` | A message must exist only if the enquiry or reservation it is about was saved    |
| `startSyncRun`, `addSyncEvent`, `finishSyncRun`                                                              | Phase 2 chooses whether a log line commits with a change or survives its failure |
| `new LocalInventoryProvider(sql)`                                                                            | Optional: read availability inside a transaction                                 |

**Expected failures are return values.** `authenticate`, the user functions and
`dispatchPendingNotifications` return an object that says what happened and carries a sentence that
is safe to show. They throw only for bugs (a malformed argument, a lost database).

**`requireAdmin()` and `requireOwner()` redirect by throwing.** Never call them inside `try/catch`.

**Dates** in the notification and channel functions are `'YYYY-MM-DD'` strings with an exclusive
end, the same as everywhere else in the project.

## 2. Recipes

### 2.1 Signing in (server action)

```ts
// src/app/admin/login/actions.ts
'use server';

import { redirect } from 'next/navigation';
import { safeNextPath } from '@/lib/auth/access';
import { authenticate } from '@/lib/auth/login';
import { startSession } from '@/lib/auth/session';
import { requestIpHash } from '@/lib/security/request';

export interface LoginState {
  message: string;
  email: string;
}

export async function signIn(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');

  const result = await authenticate(email, password, await requestIpHash());
  if (!result.ok) {
    // One message for an unknown email, a wrong password and a deactivated user;
    // another for "too many attempts". Show it as it is. Never return the password.
    return { message: result.message, email };
  }

  await startSession(result.admin);
  // `next` comes from the URL, so anyone can write anything into it.
  redirect(safeNextPath(formData.get('next')));
}
```

`authenticate` has already throttled the attempt, compared the password in constant time and written
the audit entry. The login page itself must not call `requireAdmin()`; it may call `getAdmin()` and
redirect to `/admin` when someone is already signed in.

### 2.2 Signing out, here or everywhere

```ts
// src/app/admin/actions.ts
'use server';

import { redirect } from 'next/navigation';
import { LOGIN_PATH } from '@/lib/auth/access';
import { getAdmin, requireAdmin } from '@/lib/auth/guards';
import { recordSignOut } from '@/lib/auth/login';
import { endSession, startSession } from '@/lib/auth/session';
import { actorFor, bumpSessionVersion } from '@/lib/auth/users';
import { requestIpHash } from '@/lib/security/request';

export async function signOut(): Promise<void> {
  const admin = await getAdmin();
  if (admin) await recordSignOut(admin, await requestIpHash());
  await endSession();
  redirect(LOGIN_PATH);
}

/** Ends every session of the signed-in user on every device, and keeps this one. */
export async function signOutEverywhereElse(): Promise<void> {
  const admin = await requireAdmin();
  const result = await bumpSessionVersion(admin.id, {
    actor: actorFor(admin),
    ipHash: await requestIpHash(),
  });
  // The cookie in this browser now carries the old version: issue a new one.
  if (result.ok) await startSession(result.admin);
}
```

Sign-out is a form that posts to the action, never a link.

### 2.3 A page, and an action, that need a signed-in user

```tsx
// src/app/admin/enquiries/page.tsx
import { requireAdmin } from '@/lib/auth/guards';

export default async function EnquiriesPage() {
  // Sends anyone who is not signed in to /admin/login?next=/admin/enquiries.
  const admin = await requireAdmin('/admin/enquiries');
  return <h1>Enquiries for {admin.displayName}</h1>;
}
```

```ts
// A server action: check again. A page-level check does not cover the actions used on that page.
'use server';

import { ownerOnlyProblem } from '@/lib/auth/access';
import { requireAdmin } from '@/lib/auth/guards';
import { actorFor, deactivateAdminUser } from '@/lib/auth/users';
import { requestIpHash } from '@/lib/security/request';

export async function deactivateUser(userId: string): Promise<{ message: string }> {
  const admin = await requireAdmin();
  const problem = ownerOnlyProblem(admin);
  if (problem) return { message: problem };

  const result = await deactivateAdminUser(userId, {
    actor: actorFor(admin),
    ipHash: await requestIpHash(),
  });
  return { message: result.ok ? 'The user can no longer sign in.' : result.message };
}
```

A page that only the owner may open calls `requireOwner('/admin/settings')` instead: a manager is
sent to `/admin`.

Pass only what a client component needs (`admin.displayName`, `admin.role`), never the whole object.

### 2.4 Rate-limiting a public form

```ts
import { UNKNOWN_ADDRESS_KEY } from '@/lib/security/ip';
import { consume } from '@/lib/security/rate-limit';
import { requestContext } from '@/lib/security/request';

const PER_ADDRESS = { limit: 5, windowSeconds: 60 * 60 };
const SITE_WIDE = { limit: 60, windowSeconds: 60 * 60 };

// Inside the enquiry server action, after the honeypot and fill-time checks:
const { ipHash, userAgent } = await requestContext();

const mine = await consume('enquiry:address', ipHash ?? UNKNOWN_ADDRESS_KEY, PER_ADDRESS);
if (!mine.allowed) {
  const minutes = Math.ceil(mine.retryAfterSeconds / 60);
  return {
    message: `We have had several enquiries from this connection. Please try again in ${minutes} minutes, or call us.`,
  };
}
// A second, generous limit for the whole site: the backstop if addresses are being faked.
const everyone = await consume('enquiry:all', 'all', SITE_WIDE);
if (!everyone.allowed) {
  return { message: 'We cannot take enquiries online just now. Please call us.' };
}
```

`ipHash` is also what goes into `enquiries.ip_hash` and into `recordAudit`. It is a salted digest;
the address itself never leaves `src/lib/security/ip.ts`. Use one rule per bucket name.

### 2.5 Queueing a notification, and sending it after the response

```ts
import { after } from 'next/server';
import { createEnquiryInTx, withTransaction } from '@/lib/booking';
import { dispatchPendingNotifications } from '@/lib/notify/dispatch';
import { queueEnquiryNotifications } from '@/lib/notify/queue';

const enquiry = await withTransaction(async (tx) => {
  const saved = await createEnquiryInTx(
    tx,
    input,
    { kind: 'public', label: 'Website visitor' },
    ipHash,
  );
  // Same transaction: if the enquiry is rolled back, so are its messages.
  await queueEnquiryNotifications(tx, {
    enquiryId: saved.id,
    reference: saved.reference,
    guestName: saved.guest.fullName,
    guestEmail: saved.guest.email,
    guestPhone: saved.guest.phone,
    checkIn: saved.checkIn,
    checkOut: saved.checkOut,
    adults: saved.adults,
    children: saved.children,
    unitsRequested: saved.unitsRequested,
    preferredRoom: saved.preferredRoom,
    message: saved.message,
  });
  return saved;
});

// Runs once the response has been sent. It never throws.
after(() => dispatchPendingNotifications());
```

That queues one message to the owner and, when the guest gave an email address, an acknowledgement
to the guest. With email not configured the same code runs and the messages end up
`skipped_not_configured`; the enquiry is saved either way.

For reservations: `queueReservationConfirmed(tx, {...})` and `queueReservationCancelled(tx, {...})`
(section 5.2). For a message of your own wording use `enqueueNotification` directly (section 5.1).

### 2.6 Showing channel status and email status in the dashboard

```ts
import { listChannelStatuses } from '@/lib/channels/registry';
import { emailStatus } from '@/lib/notify/email';
import { countNotifications, listNotifications } from '@/lib/notify/outbox';

const channels = await listChannelStatuses(); // Airbnb and MakeMyTrip: statusLabel "Not connected"
const email = emailStatus(); // { configured, from, host, note }: no credentials
const counts = await countNotifications(); // { pending, sent, failed, skipped_not_configured }
const recent = await listNotifications({ limit: 50 });
```

## 3. `src/lib/auth`

### 3.1 `auth/access` (pure)

| Export                    | What it does                                                                                                                                                                                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DASHBOARD_HOME`          | `'/admin'`                                                                                                                                                                                                                                                                                                                   |
| `LOGIN_PATH`              | `'/admin/login'`                                                                                                                                                                                                                                                                                                             |
| `safeNextPath(value)`     | Validates the `next` value of the sign-in page. Returns a path under `/admin` on this site (query string kept, fragment dropped), or `'/admin'` for anything else: other sites, `//host`, backslashes, control characters, `/administrator`, `/admin/../x`, the sign-in page itself, non-strings, values over 512 characters |
| `loginPath(next?)`        | `'/admin/login'`, or `'/admin/login?next=...'` when `next` passes `safeNextPath` and is not the dashboard home                                                                                                                                                                                                               |
| `AdminRole`               | `'owner' \| 'manager'`                                                                                                                                                                                                                                                                                                       |
| `isOwner(admin)`          | `admin.role === 'owner'`                                                                                                                                                                                                                                                                                                     |
| `ownerOnlyProblem(admin)` | `null` for an owner; for a manager, the sentence to show ("Only the owner can do this. ...")                                                                                                                                                                                                                                 |

### 3.2 `auth/guards` (needs a request)

| Export                    | What it does                                                                                                                                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getAdmin()`              | The signed-in `AdminUser`, or `null`: no cookie, bad or expired token, deactivated user, or a session ended from elsewhere. Reads the user from the database on every request; within one page render repeated calls share that read (React `cache`) |
| `requireAdmin(returnTo?)` | The signed-in `AdminUser`; anyone else is redirected to `loginPath(returnTo)`. Call it at the top of every page under `/admin`, in every server action and in every route handler the dashboard uses                                                 |
| `requireOwner(returnTo?)` | As `requireAdmin`, and a manager is redirected to `/admin`                                                                                                                                                                                           |

A stale cookie cannot be removed while a page renders (Next.js allows cookie writes only in actions
and route handlers). It is harmless: it stops resolving to a user, and the next sign-in overwrites
it.

### 3.3 `auth/login`

| Export                                        | What it does                                                                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `authenticate(email, password, ipHash, now?)` | Checks a sign-in. Returns `LoginResult`. Does not touch cookies. `now` exists for tests                 |
| `LoginResult`                                 | `{ ok: true, admin }` or `{ ok: false, reason: 'invalid' \| 'throttled', message, retryAfterSeconds? }` |
| `MAX_FAILED_LOGINS`                           | `5`: failed attempts per email in 15 minutes before sign-in for that email is paused                    |
| `recordSignOut(admin, ipHash)`                | Writes the `auth.logout` audit entry. The caller clears the cookie with `endSession()`                  |

How `authenticate` behaves:

- **One generic failure.** An unknown email, a wrong password and a deactivated user all return
  `reason: 'invalid'` with the same message, after the same amount of hashing work (for an unknown
  email a stand-in hash is verified).
- **Per-account throttle.** Five failed attempts for one email inside a 15-minute window; after
  that every attempt for that email, the right password included, returns `reason: 'throttled'`
  until the window ends. It works the same for emails that have no account, so a pause reveals
  nothing. For a real account it is mirrored into `admin_users.failed_login_count` and
  `locked_until`. A successful sign-in clears it.
- **Per-address throttle.** Twenty failed attempts from one address hash inside 15 minutes, whatever
  emails were tried. Successful sign-ins do not count. Requests with no address share one allowance.
- **Old hashes are upgraded.** If the stored hash was made with a lower cost than new hashes use, it
  is replaced on the next successful sign-in.
- Empty input is answered at once and is not counted.

### 3.4 `auth/session` (needs a request) and `auth/token`

| Export (`auth/session`) | What it does                                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| `startSession(admin)`   | Issues a 12-hour token for `{ id, sessionVersion }` and sets the cookie. Server Actions and Route Handlers only |
| `endSession()`          | Deletes the cookie in this browser. Server Actions and Route Handlers only                                      |
| `readSessionToken()`    | The raw cookie value. It proves nothing by itself: use `getAdmin()`                                             |
| `SESSION_COOKIE_NAME`   | `'sh_session'`                                                                                                  |
| `SESSION_TTL_SECONDS`   | `43200` (12 hours)                                                                                              |

The cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`, expires with the token, and is `Secure` in
production. One exception to `Secure`: a production build opened over plain HTTP on this computer
or the local network (`npm run start:local`, a phone on the same Wi-Fi), where some browsers refuse
a Secure cookie and nobody could sign in. A public host name never qualifies.

| Export (`auth/token`)                                       | What it does                                                                                                                                                             |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createSessionToken({ adminId, sessionVersion }, options?)` | Signs a token (HS256, `SESSION_SECRET`). Returns `{ token, expiresAt }`. Options `secret`, `now`, `ttlSeconds` are for tests                                             |
| `verifySessionToken(token, options?)`                       | `SessionClaims` (`adminId`, `sessionVersion`, `issuedAt`, `expiresAt`) or `null` for anything that is not a valid, unexpired token of ours. Never throws for a bad token |
| `sessionCookieOptions(expiresAt, secure)`                   | The cookie attributes                                                                                                                                                    |
| `sessionCookieSecure({ production, host, forwardedProto })` | The `Secure` decision described above                                                                                                                                    |
| `SessionClaims`, `TokenOptions`, `SessionCookieOptions`     | Types                                                                                                                                                                    |

The token holds the admin id (`sub`), the session version (`sv`), issuer, audience, issue and expiry
times, and nothing else.

### 3.5 `auth/session-check`

| Export                                   | What it does                                                                                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolveAdminFromToken(token, options?)` | What `getAdmin()` does once it has the cookie value: verify the token, read the user, return `null` unless the user is active and the versions match |

### 3.6 `auth/users`

`AdminUser` is `{ id, email, displayName, role, isActive, sessionVersion, failedLoginCount,
lockedUntil, lastLoginAt, createdAt, updatedAt }`. It never carries the password hash.

Every change takes a `ChangeContext`, `{ actor, ipHash? }`, and writes its audit entry in the same
transaction. Every change returns `UserChangeResult`: `{ ok: true, admin }` or
`{ ok: false, reason, message }` with `reason` one of `invalid_input`, `email_taken`,
`weak_password`, `wrong_password`, `too_many_attempts`, `not_found`, `last_owner`.

| Export                                                         | What it does                                                                                                                                                                                                |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `findAdminById(id)`                                            | `AdminUser` or `null` (also for a value that is not an id)                                                                                                                                                  |
| `findAdminByEmail(email)`                                      | `AdminUser` or `null`; the email is trimmed and lower-cased first                                                                                                                                           |
| `listAdminUsers()`                                             | Everyone, owners first, then by name                                                                                                                                                                        |
| `createAdminUser({ email, displayName, role, password }, ctx)` | Creates a user. Refuses a duplicate email and a password that fails `passwordProblem`                                                                                                                       |
| `updateAdminUser(id, { displayName?, role? }, ctx)`            | Changes name or role. The last active owner cannot be made a manager                                                                                                                                        |
| `setAdminPassword(id, newPassword, ctx)`                       | Sets a password without asking for the old one (an owner helping someone). Ends all that user's sessions and clears any sign-in lock                                                                        |
| `changeOwnPassword(id, currentPassword, newPassword, ctx)`     | For the account page. Checks the current password (five wrong tries in 15 minutes, then `too_many_attempts`). On success every session of the user ends: call `startSession(result.admin)` to keep this one |
| `deactivateAdminUser(id, ctx)`                                 | The user can no longer sign in and their sessions end. The row stays. The last active owner cannot be deactivated                                                                                           |
| `reactivateAdminUser(id, ctx)`                                 | Lets the user sign in again with the password they had                                                                                                                                                      |
| `bumpSessionVersion(id, ctx)`                                  | "Sign out everywhere": every cookie issued before now stops working on its next request                                                                                                                     |
| `actorFor(admin)`                                              | The audit `Actor` for a signed-in user: `{ kind: 'admin', adminId, label: displayName }`                                                                                                                    |
| `normaliseEmail(email)`                                        | Trimmed, lower case                                                                                                                                                                                         |
| `findAdminCredentials(email)`                                  | The user with the stored hash. For `authenticate` only; do not use it in the dashboard                                                                                                                      |
| Types                                                          | `AdminUser`, `AdminCredentials`, `AdminRole`, `ChangeContext`, `NewAdminUser`, `AdminUserChanges`, `UserChangeResult`, `UserChangeFailure`                                                                  |

### 3.7 `auth/password` (plain Node, shared with the scripts)

| Export                                       | What it does                                                                                                                                              |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `passwordProblem(password, { email? })`      | `null` when the password is acceptable, else the sentence to show. Rule: 12 to 200 characters, more than a few repeated characters, not the email address |
| `hashPassword(password)`                     | scrypt with a fresh 16-byte salt. Stored as `$scrypt$ln=15,r=8,p=3$<salt>$<hash>`: the parameters travel with the hash                                    |
| `verifyPassword(password, stored)`           | Constant-time comparison. `false`, never an exception, for a stored value that is not a hash in that format                                               |
| `passwordNeedsRehash(stored)`                | True when the stored hash used a lower cost than new hashes do                                                                                            |
| `verifyAgainstDummy(password)`               | Spends the time of one verification and returns `false`. Used by `authenticate` for unknown emails                                                        |
| `generatePassword(groups?)`                  | A random password such as `k7mpq-x2wd9-hnt4c-8rfbe` (about 99 bits for the default four groups)                                                           |
| `MIN_PASSWORD_LENGTH`, `MAX_PASSWORD_LENGTH` | `12`, `200`: for the hint under a password field                                                                                                          |

To raise the cost later, change `CURRENT` in `password.ts`. Existing hashes keep verifying with the
parameters stored in them and are upgraded as people sign in.

## 4. `src/lib/security`

### 4.1 `security/request` (needs a request)

| Export             | What it does                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `requestIpHash()`  | Salted hash of the caller's address, or `null` when no address header was sent                 |
| `requestContext()` | `{ ipHash, userAgent }`: the hash, and the User-Agent header cut to 400 characters (or `null`) |

### 4.2 `security/ip`

| Export                        | What it does                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `clientIpHash(headers)`       | The pure function behind `requestIpHash`. Reads the first entry of `X-Forwarded-For`, then `X-Real-IP`; returns HMAC-SHA-256 of the address keyed with `IP_HASH_SALT`, as 64 hex characters, or `null` |
| `throttleKey(purpose, value)` | A salted hash of any other value used as a rate-limit key (an email, a user id), so `rate_limit_hits` never holds the value itself                                                                     |
| `UNKNOWN_ADDRESS_KEY`         | The rate-limit key to use when `ipHash` is `null`: such requests share one allowance                                                                                                                   |
| `HeaderSource`                | Anything with `get(name)`: `Headers`, or what `headers()` returns                                                                                                                                      |

An IPv4 address is hashed whole. An IPv6 address is cut to its /64 prefix first, because one
subscriber controls a whole /64. `::ffff:1.2.3.4` counts as `1.2.3.4`. A value that is not an
address is ignored.

### 4.3 `security/rate-limit`

Fixed windows on `app.rate_limit_hits`, counted with one atomic `INSERT ... ON CONFLICT DO UPDATE`.

| Export                                       | What it does                                                                                                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `consume(bucket, keyHash, rule, now?)`       | Counts one hit. The first `rule.limit` calls in a window return `allowed: true`; later ones `allowed: false` with `retryAfterSeconds`          |
| `peek(bucket, keyHash, rule, now?)`          | Reads the window without counting. `allowed` means one more hit would still be within the limit                                                |
| `refund(bucket, keyHash, rule, now?)`        | Gives one hit back (never below zero). For limits that should count only failures: `consume` first, `refund` on success                        |
| `resetRateLimit(bucket, keyHash)`            | Forgets one key in one bucket                                                                                                                  |
| `cleanupRateLimits(olderThanSeconds?, now?)` | Deletes windows that started more than 48 hours ago (or the given age) and returns how many. `consume` also runs it on about one call in fifty |
| `RateLimitRule`                              | `{ limit, windowSeconds }`: whole numbers, `windowSeconds` from 1 to `MAX_WINDOW_SECONDS` (86400)                                              |
| `RateLimitResult`                            | `{ allowed, limit, count, remaining, retryAfterSeconds, resetAt }`                                                                             |

Buckets already in use: `login:account`, `login:address`, `password-change`. Pick other names for
your own (the recipe uses `enquiry:address` and `enquiry:all`), and keep one rule per bucket: two
window lengths on one bucket would not line up.

## 5. `src/lib/notify`

A message is written to `app.notification_outbox` first and sent afterwards. The outbox stores the
subject and the plain-text body; the HTML body is produced from that text at the moment of sending.

### 5.1 `notify/outbox`

| Export                                                                                  | What it does                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enqueueNotification(sql, message)`                                                     | Inserts `{ kind, recipient, subject, bodyText, relatedType?, relatedId? }` as `pending`. With `recipient` null or blank it is stored as `skipped_not_configured` instead. Throws for an address that is not one plain email address, an empty subject or body, or a `relatedId` that is not an id |
| `ownerRecipient(sql?)`                                                                  | Where owner messages go: `properties.notify_email`, else `OWNER_NOTIFY_EMAIL`, else `null`                                                                                                                                                                                                        |
| `listNotifications({ status?, relatedType?, relatedId?, limit?, before? })`             | Newest first. `limit` up to 200 (default 50); `before` pages by `createdAt`                                                                                                                                                                                                                       |
| `getNotification(id)`                                                                   | One message or `null`                                                                                                                                                                                                                                                                             |
| `countNotifications()`                                                                  | `{ pending, sent, failed, skipped_not_configured }`                                                                                                                                                                                                                                               |
| `requeueNotification(id)`                                                               | Puts a `failed` or `skipped_not_configured` message back to `pending` with its attempts reset. `false` when there is nothing to requeue (unknown, already sent, or no address)                                                                                                                    |
| `markNotificationSent(id, sql?)`, `markNotificationFailed(id, error, { giveUp }, sql?)` | Used by the dispatcher                                                                                                                                                                                                                                                                            |
| `isDeliverableAddress(value)`                                                           | True for one plain address: no display name, no comma, no line break                                                                                                                                                                                                                              |
| `NO_RECIPIENT_NOTE`                                                                     | The `lastError` text of a message that had nobody to go to                                                                                                                                                                                                                                        |
| Types                                                                                   | `OutboxMessage`, `NewNotification`, `NotificationKind`, `NotificationStatus`, `RelatedType`, `OutboxFilter`, `Queryable`                                                                                                                                                                          |

### 5.2 `notify/queue`

Each call renders the template and queues the result. All three take plain values, so they do not
depend on the booking types.

| Export                                        | Queues                                                                                                                                                                                  |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `queueEnquiryNotifications(sql, enquiry)`     | `enquiry_received_owner` (always: `skipped_not_configured` when no owner address is set) and `enquiry_ack_guest` (only when the guest gave a usable email). Returns the queued messages |
| `queueReservationConfirmed(sql, reservation)` | `reservation_confirmed_guest`, or nothing (`null`) when the guest has no usable email                                                                                                   |
| `queueReservationCancelled(sql, reservation)` | `reservation_cancelled_guest`, or `null`                                                                                                                                                |

Fields: `enquiry` is `{ enquiryId, reference, guestName, guestEmail, guestPhone, checkIn, checkOut,
adults, children, unitsRequested, preferredRoom, message }`. A reservation is `{ reservationId,
guestEmail, reference, guestName, checkIn, checkOut, adults, children }` plus, for a confirmation,
`unitCount` and the optional `quotedTotal: { amountMinor, currency }`, `checkInTime`, `checkOutTime`
(`'HH:MM'`) and `noteForGuest`; for a cancellation, the optional `noteForGuest`.

Nothing optional is invented: a confirmation states a time or an amount only when you pass one.
`reservations.cancellation_reason` is an internal note; pass text as `noteForGuest` only when it
was written for the guest.

### 5.3 `notify/templates` (pure)

| Export                                   | What it does                                                                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `enquiryReceivedOwner(enquiry)`          | `{ subject, text, html }` for the owner                                                                                     |
| `enquiryAckGuest(enquiry)`               | For the guest: the enquiry arrived; it is not a booking; availability is confirmed afterwards                               |
| `reservationConfirmedGuest(reservation)` | For the guest: the stay is confirmed                                                                                        |
| `reservationCancelledGuest(reservation)` | For the guest: the reservation is cancelled                                                                                 |
| `htmlFromText(text, title)`              | The HTML body for a plain-text body. Every character from `text` and `title` is escaped                                     |
| `escapeHtml(value)`                      | Escapes `& < > " '`                                                                                                         |
| Types                                    | `RenderedMessage`, `EnquiryOwnerMessage`, `EnquiryAckMessage`, `ReservationConfirmedMessage`, `ReservationCancelledMessage` |

Every message carries the reference, the dates in words ("Friday, 12 March 2027"), the number of
nights and guests, and the homestay's phone numbers from `src/content/site.ts`. Single-line values
are flattened and free text (the guest's message, a note) is always quoted, so nothing typed into
the form can pass itself off as part of the message.

To preview a message in the dashboard, show `bodyText` as plain text. To write a new message by
hand and still get a tidy HTML version, follow the conventions at the top of `templates.ts`: blocks
separated by an empty line; a block of `  Label: value` lines (two leading spaces) becomes a table;
a block of lines starting with `>` becomes a quotation.

### 5.4 `notify/email`

| Export                  | What it does                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `getMailer()`           | `{ configured: true, mailer }`, or `{ configured: false, reason }` when `SMTP_HOST` or `MAIL_FROM` is not set                              |
| `emailStatus()`         | `{ configured, from, host, note }` for the dashboard. Never the user name or password                                                      |
| `createMailer(config)`  | A `Mailer` for given SMTP settings: `send({ to, subject, text, html })`, `close()`. Timeouts: 10 seconds to connect, 20 seconds of silence |
| `NOT_CONFIGURED_REASON` | The sentence used when email is not set up                                                                                                 |
| Types                   | `Mailer`, `MailerState`, `OutgoingEmail`, `SendResult`, `EmailStatus`                                                                      |

### 5.5 `notify/dispatch`

| Export                                              | What it does                                                    |
| --------------------------------------------------- | --------------------------------------------------------------- |
| `dispatchPendingNotifications({ limit?, mailer? })` | Sends what is due and returns a `DispatchSummary`. Never throws |
| `DispatchSummary`                                   | `{ configured, sent, retryLater, failed, skipped, error }`      |
| `MAX_ATTEMPTS`                                      | `5`                                                             |

What one run does:

- **Email not configured:** every `pending` message becomes `skipped_not_configured`. Nothing else.
- **Configured:** up to `limit` (default 20) due messages are tried, oldest first.
  - Sent: `sent`, with `sentAt`.
  - Failed: `attempts` and `lastError` are recorded and the message stays `pending`. It is due again
    two minutes after its last attempt, times the attempts made so far.
  - After five attempts, or when the mail server refuses the recipient outright (a 5xx answer to the
    address), it becomes `failed`.
  - A message that has been pending for more than 72 hours becomes `failed` instead of being sent
    late.
- Two runs at the same moment do not send a message twice.
- If the run itself breaks (the database is unreachable), the summary carries `error` and one line
  is written to the server log.

There is no scheduler. A message that failed and is still `pending` is tried again the next time
anything calls `dispatchPendingNotifications()`. The dashboard's notifications page should offer
"Send pending now" (an action that calls it and shows the summary) and "Try again" on a failed or
skipped message (`requeueNotification(id)`, then dispatch).

## 6. `src/lib/channels`

Phase 1 connects to nothing. `docs/PHASE2_OTA_GUIDE.md` explains the boundary in full; this is what
the dashboard needs today.

| Export                                                                                          | What it does                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registry`: `listChannelStatuses()`                                                             | The seven channels in a fixed order, each `{ id, code, name, kind, isActive, connection, statusLabel, statusNote, listingCount }`. Airbnb and MakeMyTrip: `connection: 'not_connected'`, `statusLabel: 'Not connected'`. The others: `'No connection needed'` |
| `registry`: `getAdapter(code)`                                                                  | Always `null` in Phase 1                                                                                                                                                                                                                                      |
| `registry`: `describeChannel({ kind })`                                                         | The label and note for a channel kind, without the database                                                                                                                                                                                                   |
| `availability-provider`: `availabilityProvider()`                                               | The `AvailabilityProvider` to ask about free units                                                                                                                                                                                                            |
| `availability-provider`: `provider.nightlyAvailability({ range, roomTypeId?, propertyId? })`    | One `{ date, sellableUnits, freeUnits }` per night of the range                                                                                                                                                                                               |
| `availability-provider`: `provider.unitAvailability(query)`                                     | One entry per unit in display order: `{ unitId, code, name, roomTypeId, status, free, holds }`. `free` means in service and nothing held on any night of the range                                                                                            |
| `availability-provider`: `unitsFreeThroughout(units, { ignoreReservationId? })`                 | How many units are free for the whole range: the number a guest can be offered. With `ignoreReservationId`, nights that reservation already holds count as free (for asking whether it can move)                                                              |
| `availability-provider`: `LocalInventoryProvider`, `MAX_AVAILABILITY_NIGHTS`                    | The implementation (reads `app.stay_allocations`), and the longest range a query may cover (800 nights)                                                                                                                                                       |
| `sync-log`: `listSyncRuns({ channelCode?, limit? })`, `listSyncEvents(runId)`, `getSyncRun(id)` | For the channel page. Empty in Phase 1                                                                                                                                                                                                                        |
| `sync-log`: `startSyncRun`, `addSyncEvent`, `finishSyncRun`                                     | Writers for Phase 2                                                                                                                                                                                                                                           |
| `types`                                                                                         | `ChannelCode`, `CHANNEL_CODES`, `OTA_CHANNEL_CODES`, `isChannelCode`, `isOtaChannelCode`, and the Phase 2 shapes                                                                                                                                              |
| `date-only`, `ical`, `calendar-sync`, `reconcile`                                               | Pure helpers for Phase 2 (see the guide)                                                                                                                                                                                                                      |

An out-of-service unit is never counted as free. Availability read here is information: only the
database's overlap constraint, at the moment of writing, makes a booking safe.

The public site may show availability only when `properties.public_availability` is true
(`docs/ARCHITECTURE.md`, rule 2). These functions do not check that switch: the page that calls
them must.

## 7. Command-line scripts

| Command                                                              | What it does                                                                                                                                                               |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run admin:create -- --email you@example.com --name "Your Name"` | Creates a dashboard user in the target database (`DATABASE_URL`, else the local one) and prints a generated password once. The first user is an owner, later ones managers |
| `... --role owner` or `--role manager`                               | Chooses the role                                                                                                                                                           |
| `... --password "a long phrase of your own"`                         | Uses that password (at least 12 characters) instead of a generated one                                                                                                     |
| `npm run admin:create -- --email you@example.com`                    | For an existing user: a new password, active again, sign-in lock cleared, signed out everywhere. This is how to get back in after being locked out                         |
| `npm run admin:create email=you@example.com name="Your Name"`        | The same without dashes, for shells that drop the `--` (some PowerShell versions)                                                                                          |
| `npm run admin:create`                                               | In a terminal, asks for the email and the name                                                                                                                             |

`npm run dev` calls `ensureDevAdmin(sql)` from `scripts/lib/dev-admin.ts`: it creates
`owner@sirihomestay.local` (role owner) with a random password and writes both to
`.local/dev-admin.txt`. Later starts print where the password is. If the local database is reset
the user is recreated with the password already in the file; if the file is deleted a new password
is issued and written. It refuses any database that is not on this computer.

Both scripts write an audit entry (`admin_user.create` or `admin_user.password_reset`) with the
actor label "Command line (npm run admin:create)" or "Local development setup (npm run dev)".

## 8. `GET /api/health`

Always `200` while the site is serving:

```json
{ "status": "ok", "database": "up" }
```

`database` is `"down"` when a `select 1` does not answer within one second or the database is not
configured. The status stays 200 and `status` stays `"ok"` because the public pages do not need the
database: a monitor that should alert on a database outage must look at the `database` field. The
response has `Cache-Control: private, no-store, max-age=0` and nothing else in it: no version, no
host name, no error text.

## 9. What is written to the audit log

`entity_type` is `admin_user` for all of these.

| Action                                           | Written by                                                   | Actor                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `auth.login`                                     | `authenticate`, success                                      | the user                                                                        |
| `auth.login_failed`                              | `authenticate`, wrong email or password, or deactivated user | "Sign-in page" (public). The email typed for an unknown account is not recorded |
| `auth.lockout`                                   | `authenticate`, on the failure that reaches the limit        | "Sign-in protection" (system)                                                   |
| `auth.login_throttled`                           | `authenticate`, once per window when an address is paused    | "Sign-in page"                                                                  |
| `auth.logout`                                    | `recordSignOut`                                              | the user                                                                        |
| `auth.sign_out_everywhere`                       | `bumpSessionVersion`                                         | `ctx.actor`                                                                     |
| `admin_user.create`                              | `createAdminUser`, the scripts                               | `ctx.actor`, or the script's label                                              |
| `admin_user.update`                              | `updateAdminUser` (with before and after)                    | `ctx.actor`                                                                     |
| `admin_user.password_reset`                      | `setAdminPassword`, `admin:create` on an existing user       | `ctx.actor`, or the script's label                                              |
| `admin_user.password_change`                     | `changeOwnPassword`, success                                 | `ctx.actor`                                                                     |
| `admin_user.password_change_failed`              | `changeOwnPassword`, wrong current password                  | `ctx.actor`                                                                     |
| `admin_user.deactivate`, `admin_user.reactivate` | `deactivateAdminUser`, `reactivateAdminUser`                 | `ctx.actor`                                                                     |

No entry ever contains a password, a hash or an address. Queueing and sending notifications is not
audited: the outbox is its own record.

## 10. Things to know before going live

1. **Client address.** `clientIpHash` trusts the first entry of `X-Forwarded-For`. That is right
   when the hosting platform or reverse proxy sets or overwrites the header. If the proxy appends
   to whatever the browser sent, a visitor can choose their own "address" and step around the
   per-address limits. Check the proxy; the site-wide bucket in recipe 2.4 is the backstop. Sign-in
   is protected by the per-account limit as well.
2. **A locked-out owner.** Anyone who knows an owner's email can keep that account paused by
   failing five sign-ins every 15 minutes. This is the price of a per-account limit. The remedy is
   on the server: `npm run admin:create -- --email owner@example.com` resets the password and
   clears the lock.
3. **`SESSION_SECRET`** must be at least 32 random characters in production (`src/lib/env.ts`
   refuses to start a session without it). Changing it signs everyone out. `IP_HASH_SALT`, when not
   set, is derived from it: changing either also changes every address hash, which only matters for
   rate limits in flight.
4. **Email.** Without `SMTP_HOST` and `MAIL_FROM` nothing is sent and every message is recorded as
   `skipped_not_configured`. Owner notices also need an address: the dashboard's
   `properties.notify_email`, or `OWNER_NOTIFY_EMAIL`.
5. **No scheduler.** Rate-limit clean-up and notification retries happen as a side effect of
   traffic (sections 4.3 and 5.5). On a very quiet site a failed message waits until the next
   enquiry or until someone presses "Send pending now".
6. **Session length.** Twelve hours from sign-in, not extended by activity.

## 11. Tests

```
npx vitest run --project unit tests/unit/platform
npx vitest run --project db tests/db/platform
```

The database tests start their own PostgreSQL (`tests/db/global-setup.ts`). On a machine where
other test runs are active, give this one its own port and folder through the `TEST_DB_PORT` and
`TEST_DB_DIR` environment variables (for example `54352` and `.local/test-pgdata-platform`).

`auth/guards`, `auth/session` and `security/request` call `next/headers` and `next/navigation`,
which work only inside a running Next.js request. They are thin on purpose: everything they decide
is in `auth/session-check`, `auth/token`, `auth/access` and `security/ip`, which are tested directly.
The wrappers themselves are tested in `tests/db/platform/guards.test.ts` with stand-ins for those two
Next.js modules (a fake cookie store, fake headers, a `redirect` that throws). That proves the
wiring, not Next.js: cover a real sign-in, a dashboard page and a sign-out with Playwright as well.
