// Creates a dashboard user, or resets the password of an existing one, in the
// target database (DATABASE_URL, else the local one).
//
//   npm run admin:create -- --email you@example.com --name "Your Name"
//   npm run admin:create -- --email you@example.com --name "Your Name" --role owner
//   npm run admin:create -- --email you@example.com --password "a long phrase of your own"
//
// Without --password a strong one is generated and printed once. For an
// existing user the password is replaced, the user is made active again, any
// sign-in lock is cleared and every session of theirs is ended; --name and
// --role change those too when given.
//
// The first user created is an owner unless --role says otherwise; later ones
// are managers.
//
// If your shell drops the "--" (some PowerShell versions do), write the same
// values without dashes; this form needs no "--" in any shell:
//   npm run admin:create email=you@example.com name="Your Name"
// With nothing after the command, the script asks for the email and the name.
import './lib/env';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { generatePassword } from '../src/lib/auth/password';
import { saveAdminUser, type AdminRole } from './lib/dev-admin';
import { targetDatabaseUrl } from './lib/local-config';

interface Options {
  email?: string;
  name?: string;
  password?: string;
  role?: string;
  help: boolean;
}

const USAGE = [
  'Usage:',
  '  npm run admin:create -- --email you@example.com --name "Your Name" [--role owner|manager] [--password "..."]',
  '  npm run admin:create email=you@example.com name="Your Name"     (the same, for shells that drop "--")',
  '',
  '  --email     Sign-in email of the user to create or reset (required).',
  '  --name      Name shown in the dashboard (required for a new user).',
  '  --role      owner or manager. The first user is an owner by default, later ones managers.',
  '  --password  Use this password instead of a generated one (at least 12 characters).',
].join('\n');

const OPTION_NAMES = ['email', 'name', 'password', 'role'] as const;
type OptionName = (typeof OPTION_NAMES)[number];

function isOptionName(value: string): value is OptionName {
  return (OPTION_NAMES as readonly string[]).includes(value);
}

function readOptions(): Options {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      password: { type: 'string' },
      role: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
    allowPositionals: true,
  });
  const options: Options = { ...values, help: values.help };
  // The dash-free form: email=you@example.com name="Your Name".
  for (const positional of positionals) {
    const separator = positional.indexOf('=');
    const key = separator > 0 ? positional.slice(0, separator) : '';
    if (!isOptionName(key)) {
      throw new Error(`Did not understand "${positional}".\n\n${USAGE}`);
    }
    options[key] ??= positional.slice(separator + 1);
  }
  return options;
}

async function askForMissing(options: Options): Promise<Options> {
  if (options.email || !process.stdin.isTTY || !process.stdout.isTTY) return options;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const email = (await prompt.question('Email of the dashboard user: ')).trim();
    const name =
      options.name ??
      (await prompt.question('Their name (leave empty if the user already exists): ')).trim();
    return { ...options, email: email || undefined, name: name || undefined };
  } finally {
    prompt.close();
  }
}

/** Host, port and database only: the password in the URL is never printed. */
function describeTarget(url: string): string {
  const parsed = new URL(url);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  return `"${database}" on ${parsed.hostname}:${parsed.port || '5432'}`;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

function parseRole(value: string | undefined): AdminRole | undefined {
  if (value === undefined) return undefined;
  if (value === 'owner' || value === 'manager') return value;
  throw new Error(`--role must be "owner" or "manager", not "${value}".`);
}

async function main() {
  const options = await askForMissing(readOptions());
  if (options.help) {
    console.log(USAGE);
    return;
  }
  if (!options.email) {
    throw new Error(`An email address is needed.\n\n${USAGE}`);
  }
  const requestedRole = parseRole(options.role);
  const generated = options.password === undefined;
  const password = options.password ?? generatePassword();

  const url = targetDatabaseUrl();
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const email = options.email.trim().toLowerCase();
    const existing = await sql<{ id: string }[]>`
      select id from app.admin_users where email = ${email}
    `;
    let role = requestedRole;
    if (existing.length === 0) {
      if (!options.name) {
        throw new Error(
          `No dashboard user has the email ${email}. To create one, give their name as well: --name "Their Name".`,
        );
      }
      if (!role) {
        const owners = await sql<{ id: string }[]>`
          select id from app.admin_users where role = 'owner' and is_active limit 1
        `;
        role = owners.length === 0 ? 'owner' : 'manager';
      }
    }

    const user = await saveAdminUser(sql, {
      email,
      password,
      displayName: options.name,
      role,
      actorLabel: 'Command line (npm run admin:create)',
    });

    console.log(
      user.created
        ? `Created dashboard user ${user.email} (${user.displayName}, ${user.role}) in ${describeTarget(url)}.`
        : `Reset dashboard user ${user.email} (${user.displayName}, ${user.role}) in ${describeTarget(url)}: new password, signed out everywhere, any lock cleared.`,
    );
    if (generated) {
      console.log('');
      console.log(`  Password: ${password}`);
      console.log('');
      console.log('This is the only time it is shown. Store it in a password manager now.');
    } else {
      console.log('The password is the one you gave on the command line.');
      console.log(
        'It may now be in your shell history: clear it, or change the password after signing in.',
      );
    }
    console.log('Sign in at /admin/login.');
  } catch (error) {
    const code = errorCode(error);
    // 3F000: schema does not exist. 42P01: table does not exist.
    if (code === '3F000' || code === '42P01') {
      throw new Error('The tables do not exist yet. Run "npm run db:migrate" first.');
    }
    if (code === 'ECONNREFUSED') {
      throw new Error(
        `Could not reach the database ${describeTarget(url)}. For the local one, start it with "npm run db:start" in another terminal (or keep "npm run dev" running) and try again.`,
      );
    }
    throw error;
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
