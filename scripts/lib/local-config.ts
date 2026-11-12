// The built-in local PostgreSQL (development only). `npm run dev` uses it when
// DATABASE_URL is not set.
import './env';
import { superuserUrl } from './local-pg';

export const LOCAL_DB_PORT = Number(process.env.LOCAL_DB_PORT ?? 54341);
export const LOCAL_DB_NAME = process.env.LOCAL_DB_NAME ?? 'siri_homestay';
export const LOCAL_DB_DIR = process.env.LOCAL_DB_DIR ?? '.local/pgdata';
export const LOCAL_DATABASE_URL = superuserUrl(LOCAL_DB_PORT, LOCAL_DB_NAME);

/** The database the CLI scripts act on: DATABASE_URL if set, else the local one. */
export function targetDatabaseUrl(): string {
  return process.env.DATABASE_URL || LOCAL_DATABASE_URL;
}
