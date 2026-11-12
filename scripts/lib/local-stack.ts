// Brings the local stack up for `npm run dev` and `npm run start:local`:
// PostgreSQL (unless DATABASE_URL points elsewhere), migrations, base data and a
// dashboard login. Returns the environment for the Next.js process and a stop().
import { createConnection } from 'node:net';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postgres from 'postgres';
import { isLocalDatabaseUrl } from './env';
import { ensureDatabase, startLocalPostgres } from './local-pg';
import {
  LOCAL_DATABASE_URL,
  LOCAL_DB_DIR,
  LOCAL_DB_NAME,
  LOCAL_DB_PORT,
} from './local-config';
import { applyMigrations } from './migrations';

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

/** A stable local secret so dashboard sessions survive restarts of `npm run dev`. */
function localSecret(name: string): string {
  const file = resolve('.local', `${name}.txt`);
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  mkdirSync(resolve('.local'), { recursive: true });
  const value = randomBytes(48).toString('base64url');
  writeFileSync(file, `${value}\n`, { mode: 0o600 });
  return value;
}

export interface LocalStack {
  env: Record<string, string>;
  stop: () => Promise<void>;
}

export async function startLocalStack(log: (message: string) => void): Promise<LocalStack> {
  const configuredUrl = process.env.DATABASE_URL;
  const useEmbedded = !configuredUrl;
  let stopDatabase = async () => {};

  if (useEmbedded) {
    if (await portOpen(LOCAL_DB_PORT)) {
      log(`Using the PostgreSQL already running on 127.0.0.1:${LOCAL_DB_PORT}.`);
    } else {
      log('Starting the local PostgreSQL…');
      const pg = await startLocalPostgres({
        dataDir: LOCAL_DB_DIR,
        port: LOCAL_DB_PORT,
        persistent: true,
      });
      stopDatabase = async () => {
        await pg.stop();
      };
    }
    await ensureDatabase(LOCAL_DB_PORT, LOCAL_DB_NAME);
  } else if (!isLocalDatabaseUrl(configuredUrl)) {
    log('DATABASE_URL points to a remote database: it is used as is (no migrations run here).');
  }

  const databaseUrl = configuredUrl || LOCAL_DATABASE_URL;
  if (useEmbedded || isLocalDatabaseUrl(databaseUrl)) {
    const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
    try {
      const applied = await applyMigrations(sql, log);
      if (applied.length) log(`${applied.length} migration(s) applied.`);
      const { seedBaseData } = await import('../../db/seed/seed');
      await seedBaseData(sql);
      const { ensureDevAdmin } = await import('./dev-admin');
      const admin = await ensureDevAdmin(sql);
      log(
        admin.created
          ? `Dashboard login created: ${admin.email} / ${admin.password} (also saved in .local/dev-admin.txt)`
          : `Dashboard login: ${admin.email} (password in .local/dev-admin.txt)`,
      );
    } finally {
      await sql.end();
    }
  }

  return {
    env: {
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: process.env.SESSION_SECRET || localSecret('session-secret'),
      NEXT_TELEMETRY_DISABLED: '1',
    },
    stop: stopDatabase,
  };
}
