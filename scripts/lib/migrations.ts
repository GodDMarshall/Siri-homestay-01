// Minimal SQL migration runner: applies db/migrations/NNNN_name.sql in order,
// each in its own transaction, and records it in app_meta.schema_migrations.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type postgres from 'postgres';

const MIGRATIONS_DIR = resolve(process.cwd(), 'db', 'migrations');

export interface MigrationFile {
  version: string;
  name: string;
  path: string;
}

export function listMigrations(): MigrationFile[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((file) => /^\d{4}_[a-z0-9_]+\.sql$/.test(file))
    .sort()
    .map((file) => {
      const [version, ...rest] = file.replace(/\.sql$/, '').split('_');
      return { version: version!, name: rest.join('_'), path: join(MIGRATIONS_DIR, file) };
    });
}

export async function applyMigrations(
  sql: postgres.Sql,
  log: (message: string) => void = () => {},
): Promise<string[]> {
  await sql.unsafe(`
    create schema if not exists app_meta;
    create table if not exists app_meta.schema_migrations (
      version text primary key,
      name text not null,
      applied_at timestamptz not null default now()
    );`);
  const appliedRows = await sql<
    { version: string }[]
  >`select version from app_meta.schema_migrations`;
  const applied = new Set(appliedRows.map((row) => row.version));
  const newlyApplied: string[] = [];

  for (const migration of listMigrations()) {
    if (applied.has(migration.version)) continue;
    const body = readFileSync(migration.path, 'utf8');
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into app_meta.schema_migrations (version, name)
               values (${migration.version}, ${migration.name})`;
    });
    log(`applied ${migration.version}_${migration.name}`);
    newlyApplied.push(migration.version);
  }
  return newlyApplied;
}
