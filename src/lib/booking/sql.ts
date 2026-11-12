import 'server-only';
import postgres from 'postgres';
import type { Actor } from '@/lib/audit';
import { db } from '@/lib/db';
import type { Page, PageRequest } from './types';

// Plumbing shared by the booking services: transactions, savepoints, reading
// PostgreSQL errors, paging. Not part of the public API, except for
// `withTransaction` and the handle types, which `index.ts` re-exports.

/** An open transaction (or a savepoint inside one). */
export type Tx = postgres.TransactionSql;

/** The connection pool or an open transaction: anything a query can run on. */
export type Db = postgres.Sql | postgres.TransactionSql;

const DEADLOCK_DETECTED = '40P01';
const SERIALIZATION_FAILURE = '40001';
const MAX_ATTEMPTS = 3;

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Runs `work` in one transaction on the application's pool and resolves with
 * its result. Everything `work` does through `tx` is committed together, or
 * not at all when it throws.
 *
 * When PostgreSQL ends the transaction because it deadlocked with another one,
 * nothing was saved, and `work` is run again (up to three attempts in all). So
 * `work` must only touch the database: no emails, no network calls. That is
 * also what keeps the transaction short, which matters because writers of
 * stay allocations queue behind one another.
 */
export async function withTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      // Read committed, whatever the server's default: after a refused write a
      // service reads what is in the way, and that read must see rows that were
      // committed while this transaction was waiting its turn.
      return (await db().begin('isolation level read committed', work)) as T;
    } catch (error) {
      const code = pgErrorOf(error)?.code;
      const retriable = code === DEADLOCK_DETECTED || code === SERIALIZATION_FAILURE;
      if (!retriable || attempt >= MAX_ATTEMPTS) throw error;
      await pause(15 * attempt + Math.floor(Math.random() * 25));
    }
  }
}

/**
 * Runs `work` inside a savepoint. When it throws, only what it did is undone:
 * the surrounding transaction stays usable, which lets a service read what is
 * in the way and report it after a refused write.
 */
export async function withSavepoint<T>(tx: Tx, work: (sp: Tx) => Promise<T>): Promise<T> {
  return (await tx.savepoint(work)) as T;
}

/**
 * Makes a function that works inside a caller's transaction all-or-nothing on
 * its own: it runs in a savepoint, so when it throws, everything it did is
 * undone and the caller's transaction is exactly as it was before the call, and
 * still usable. Every exported `...InTx` function is wrapped in this.
 */
export function atomic<Args extends unknown[], Result>(
  work: (tx: Tx, ...args: Args) => Promise<Result>,
): (tx: Tx, ...args: Args) => Promise<Result> {
  return (tx, ...args) => withSavepoint(tx, (sp) => work(sp, ...args));
}

/** The PostgresError inside `error`, or null when it is something else. */
export function pgErrorOf(error: unknown): postgres.PostgresError | null {
  if (error instanceof postgres.PostgresError) return error;
  // A second copy of postgres.js (development reloads) fails `instanceof`.
  if (
    error instanceof Error &&
    error.name === 'PostgresError' &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return error as postgres.PostgresError;
  }
  return null;
}

/** True when `error` is the given SQLSTATE (and constraint, when one is named). */
export function isPgError(error: unknown, code: string, constraint?: string): boolean {
  const pgError = pgErrorOf(error);
  if (!pgError || pgError.code !== code) return false;
  return constraint === undefined || pgError.constraint_name === constraint;
}

export const PG = {
  uniqueViolation: '23505',
  exclusionViolation: '23P01',
  foreignKeyViolation: '23503',
  /** Trigger stay_allocations_2_unit_in_service: the unit is out of service. */
  unitOutOfService: 'SH001',
} as const;

export const NO_OVERLAP_CONSTRAINT = 'stay_allocations_no_overlap';

const IP_HASH_PATTERN = /^[A-Za-z0-9+/=_-]{32,128}$/;

/**
 * The ip hash to store, or null. The database accepts only a digest (never an
 * address); a caller that passes something else has a bug, and hears about it
 * here instead of through a failed constraint halfway into a transaction.
 */
export function cleanIpHash(ipHash: string | null | undefined): string | null {
  if (ipHash === null || ipHash === undefined || ipHash === '') return null;
  if (!IP_HASH_PATTERN.test(ipHash)) {
    throw new TypeError(
      'ipHash must be the salted digest of the address (32 to 128 hex or base64 characters), never the address itself.',
    );
  }
  return ipHash;
}

/** The dashboard user behind an actor, for `created_by` and `handled_by` columns. */
export function adminIdOf(actor: Actor): string | null {
  return actor.kind === 'admin' ? actor.adminId : null;
}

/** Escapes the wildcard characters of LIKE, so a search for "50%" finds just that. */
export function likePattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export interface PageWindow {
  page: number;
  pageSize: number;
  offset: number;
}

/** Page number and size with defaults applied and nonsense clamped. */
export function pageWindow(request: PageRequest | undefined): PageWindow {
  const rawPage = request?.page;
  const rawSize = request?.pageSize;
  const page = Number.isInteger(rawPage) && (rawPage as number) >= 1 ? (rawPage as number) : 1;
  const pageSize =
    Number.isInteger(rawSize) && (rawSize as number) >= 1
      ? Math.min(rawSize as number, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/**
 * Builds a page from rows that carry the overall count in `totalCount` (from
 * `count(*) over ()`). A page past the end has no row to carry the count, so
 * `countAll` is asked for it in that one case.
 */
export async function toPage<Row extends { totalCount: number }>(
  rows: readonly Row[],
  window: PageWindow,
  countAll: () => Promise<number>,
): Promise<Page<Omit<Row, 'totalCount'>>> {
  const first = rows[0];
  const total = first ? first.totalCount : window.page > 1 ? await countAll() : 0;
  const items = rows.map((row) => {
    const { totalCount: _totalCount, ...item } = row;
    return item;
  });
  return {
    items,
    total,
    page: window.page,
    pageSize: window.pageSize,
    pageCount: Math.max(1, Math.ceil(total / window.pageSize)),
  };
}
