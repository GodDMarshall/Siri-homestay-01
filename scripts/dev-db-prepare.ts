// Prepares one named database on the local PostgreSQL, for a second development
// server or a manual trial that must not touch the main local database:
// creates it, creates or updates the tables, adds the base data and the local
// dashboard sign-in, and (with --demo) the fictional test bookings.
//
//   npm run db:start                                   (in another terminal)
//   npm run db:prepare -- --name siri_trial --demo
//   npm run db:prepare -- --name siri_trial --reset    (start again from empty)
//
// It prints the DATABASE_URL to start a server with.
import './lib/env';
import { createConnection } from 'node:net';
import postgres from 'postgres';
import { dropDatabase, ensureDatabase, superuserUrl } from './lib/local-pg';
import { LOCAL_DB_PORT } from './lib/local-config';
import { applyMigrations } from './lib/migrations';

function portOpen(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => done(false));
  });
}

function option(name: string): string | undefined {
  const args = process.argv.slice(2);
  const index = args.indexOf(`--${name}`);
  if (index >= 0) return args[index + 1];
  return args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
}

function flag(name: string): boolean {
  const args = process.argv.slice(2);
  return args.includes(`--${name}`) || args.includes(name);
}

async function main() {
  const name = option('name');
  if (!name || !/^[a-z][a-z0-9_]{2,40}$/.test(name)) {
    throw new Error(
      'Give the database a name: --name siri_trial (lower-case letters, digits and underscores).',
    );
  }
  const port = Number(option('port') ?? LOCAL_DB_PORT);
  if (!(await portOpen(port))) {
    throw new Error(
      `No PostgreSQL is running on 127.0.0.1:${port}. Start it first with "npm run db:start" in another terminal.`,
    );
  }

  if (flag('reset')) await dropDatabase(port, name);
  await ensureDatabase(port, name);

  const url = superuserUrl(port, name);
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const applied = await applyMigrations(sql, (message) => console.log(`[db] ${message}`));
    console.log(`[db] ${applied.length} migration(s) applied to "${name}".`);

    const { seedBaseData } = await import('../db/seed/seed');
    await seedBaseData(sql);

    if (flag('demo')) {
      const existing = await sql<{ n: number }[]>`select count(*)::int as n from app.reservations`;
      if ((existing[0]?.n ?? 0) > 0) {
        console.log('[db] Bookings already exist: the fictional test bookings were not added.');
      } else {
        const { seedDemoData } = await import('../db/seed/seed-demo');
        await seedDemoData(sql);
        console.log('[db] Fictional test bookings added (guests named "Test Guest ...").');
      }
    }

    const { ensureDevAdmin } = await import('./lib/dev-admin');
    const admin = await ensureDevAdmin(sql, { file: option('admin-file') });
    console.log(`[db] Dashboard sign-in: ${admin.email} / ${admin.password}`);
  } finally {
    await sql.end();
  }

  console.log(`DATABASE_URL=${url}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
