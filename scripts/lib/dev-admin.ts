// Dashboard users from the command line.
//
// These scripts run under tsx, outside Next.js, so they cannot import anything
// that starts with `import 'server-only'` or uses next/headers (src/lib/auth/users.ts,
// src/lib/audit.ts). What they share with the site is the one thing that must be
// identical on both sides: the password hashing in src/lib/auth/password.ts,
// which is a plain Node module for exactly this reason. The few statements
// below write the same columns the site's own user functions write.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type postgres from 'postgres';
import { generatePassword, hashPassword, passwordProblem } from '../../src/lib/auth/password';

export type AdminRole = 'owner' | 'manager';

export interface SavedAdminUser {
  id: string;
  email: string;
  displayName: string;
  role: AdminRole;
  /** True when the user did not exist before. */
  created: boolean;
}

export interface SaveAdminUserInput {
  email: string;
  password: string;
  /** Required for a new user. For an existing one, changes the name only when given. */
  displayName?: string;
  /** For a new user defaults to manager. For an existing one, changes the role only when given. */
  role?: AdminRole;
  /** Who did it, for the audit log. */
  actorLabel: string;
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  role: AdminRole;
}

/**
 * Creates a dashboard user, or resets an existing one: new password, active
 * again, sign-in lock cleared, every session ended. Writes the audit entry in
 * the same transaction.
 */
export async function saveAdminUser(
  sql: postgres.Sql,
  input: SaveAdminUserInput,
): Promise<SavedAdminUser> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) {
    throw new Error(`"${input.email}" is not a complete email address.`);
  }
  const problem = passwordProblem(input.password, { email });
  if (problem) throw new Error(`That password cannot be used. ${problem}`);
  const displayName = input.displayName?.trim();
  if (displayName !== undefined && (displayName === '' || displayName.length > 120)) {
    throw new Error('The name must be between 1 and 120 characters.');
  }
  const passwordHash = await hashPassword(input.password);

  return sql.begin(async (tx) => {
    const existing = await tx<UserRow[]>`
      select id, email, display_name, role from app.admin_users where email = ${email} for update
    `;
    const before = existing[0];

    let row: UserRow | undefined;
    if (before) {
      const updated = await tx<UserRow[]>`
        update app.admin_users
           set password_hash = ${passwordHash},
               display_name = ${displayName ?? before.display_name},
               role = ${input.role ?? before.role},
               is_active = true,
               failed_login_count = 0,
               locked_until = null,
               session_version = session_version + 1
         where id = ${before.id}
        returning id, email, display_name, role
      `;
      row = updated[0];
      // A reset is how someone who is locked out gets back in, so the sign-in
      // throttle for accounts is cleared as well. Its keys are salted hashes
      // that this script cannot recompute, hence the whole bucket.
      await tx`delete from app.rate_limit_hits where bucket = 'login:account'`;
    } else {
      if (!displayName) throw new Error('A new user needs a name.');
      const inserted = await tx<UserRow[]>`
        insert into app.admin_users (email, display_name, password_hash, role)
        values (${email}, ${displayName}, ${passwordHash}, ${input.role ?? 'manager'})
        returning id, email, display_name, role
      `;
      row = inserted[0];
    }
    if (!row) throw new Error('The dashboard user could not be saved.');

    await tx`
      insert into app.audit_log (actor_label, action, entity_type, entity_id, summary, after)
      values (
        ${input.actorLabel},
        ${before ? 'admin_user.password_reset' : 'admin_user.create'},
        'admin_user',
        ${row.id},
        ${
          before
            ? `Set a new password for ${row.email} from the command line. All their sessions were ended.`
            : `Created dashboard user ${row.email} (${row.role}) from the command line.`
        },
        ${tx.json({ email: row.email, display_name: row.display_name, role: row.role })}
      )
    `;
    return {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      created: !before,
    };
  });
}

export const DEV_ADMIN_EMAIL = 'owner@sirihomestay.local';
const DEV_ADMIN_FILE = '.local/dev-admin.txt';

function isThisComputer(host: string): boolean {
  const name = host.replace(/^\[|\]$/g, '');
  return name === 'localhost' || name === '127.0.0.1' || name === '::1';
}

function readStoredPassword(file: string): string | null {
  if (!existsSync(file)) return null;
  const match = /^Password:[ \t]*(\S+)[ \t]*$/m.exec(readFileSync(file, 'utf8'));
  const password = match?.[1];
  return password && passwordProblem(password, { email: DEV_ADMIN_EMAIL }) === null
    ? password
    : null;
}

function writeLoginFile(file: string, password: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const lines = [
    'Siri Homestay dashboard: sign-in for local development on this computer only.',
    'Created by "npm run dev". Never use this account or this file on a real server.',
    '',
    'Address:  http://localhost:3000/admin/login',
    `Email:    ${DEV_ADMIN_EMAIL}`,
    `Password: ${password}`,
    '',
  ];
  writeFileSync(file, lines.join('\n'), { mode: 0o600 });
}

/**
 * Makes sure the local development login exists and returns it.
 *
 * First run: creates `owner@sirihomestay.local` (role owner) with a random
 * password and writes both to `.local/dev-admin.txt`; `created` is true.
 * Later runs: returns the password stored in that file; `created` is false.
 *
 * If the user and the file ever disagree (the database was reset, or the file
 * was deleted), the login is repaired and `created` is true again, so that the
 * caller prints the password that now works.
 *
 * It refuses to run against a database that is not on this computer.
 */
export async function ensureDevAdmin(
  sql: postgres.Sql,
  options: { file?: string } = {},
): Promise<{ email: string; password: string; created: boolean }> {
  if (!sql.options.host.every(isThisComputer)) {
    throw new Error(
      'The development login is only ever created in a database on this computer. For a real dashboard user run "npm run admin:create".',
    );
  }
  const file = resolve(options.file ?? DEV_ADMIN_FILE);
  const storedPassword = readStoredPassword(file);
  const rows = await sql<{ id: string }[]>`
    select id from app.admin_users where email = ${DEV_ADMIN_EMAIL}
  `;
  if (rows.length > 0 && storedPassword) {
    return { email: DEV_ADMIN_EMAIL, password: storedPassword, created: false };
  }

  // A database that was reset keeps the password already written down; a
  // missing file means nobody knows the password, so a new one is issued.
  const password = storedPassword ?? generatePassword();
  await saveAdminUser(sql, {
    email: DEV_ADMIN_EMAIL,
    password,
    displayName: 'Local owner',
    role: 'owner',
    actorLabel: 'Local development setup (npm run dev)',
  });
  writeLoginFile(file, password);
  return { email: DEV_ADMIN_EMAIL, password, created: true };
}
