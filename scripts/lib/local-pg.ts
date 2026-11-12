// Embedded PostgreSQL for local development and automated tests.
// Uses real PostgreSQL binaries distributed through npm (embedded-postgres),
// so migrations and row-level security behave exactly as on a server.
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import postgres from 'postgres';

export interface LocalPgOptions {
  dataDir: string;
  port: number;
  persistent: boolean;
}

export const LOCAL_SUPERUSER = 'postgres';
export const LOCAL_SUPERUSER_PASSWORD = 'postgres';

export async function startLocalPostgres(options: LocalPgOptions): Promise<EmbeddedPostgres> {
  const dataDir = resolve(options.dataDir);
  mkdirSync(resolve(dataDir, '..'), { recursive: true });
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: LOCAL_SUPERUSER,
    password: LOCAL_SUPERUSER_PASSWORD,
    port: options.port,
    persistent: options.persistent,
    // initdb refuses to run as root (e.g. inside CI containers).
    createPostgresUser: typeof process.getuid === 'function' && process.getuid() === 0,
    onLog: () => {},
    onError: (message) => {
      if (process.env.DEBUG_LOCAL_PG) console.error(String(message));
    },
  });
  if (!existsSync(resolve(dataDir, 'PG_VERSION'))) {
    await pg.initialise();
  }
  await pg.start();
  return pg;
}

export function superuserUrl(port: number, database: string): string {
  return `postgres://${LOCAL_SUPERUSER}:${LOCAL_SUPERUSER_PASSWORD}@127.0.0.1:${port}/${database}`;
}

export async function ensureDatabase(port: number, database: string): Promise<void> {
  const sql = postgres(superuserUrl(port, 'postgres'), { max: 1, onnotice: () => {} });
  try {
    const rows = await sql`select 1 from pg_database where datname = ${database}`;
    if (rows.length === 0) {
      await sql.unsafe(`create database "${database.replace(/"/g, '')}"`);
    }
  } finally {
    await sql.end();
  }
}

export async function dropDatabase(port: number, database: string): Promise<void> {
  const sql = postgres(superuserUrl(port, 'postgres'), { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(`drop database if exists "${database.replace(/"/g, '')}" with (force)`);
  } finally {
    await sql.end();
  }
}
