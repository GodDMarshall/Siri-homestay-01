import 'server-only';
import type postgres from 'postgres';

// The audit log (app.audit_log) is append-only: the database refuses UPDATE and
// DELETE on it. Pass the transaction that makes the change, so the entry is
// committed or rolled back together with what it describes.

/** Who acted. `label` is shown in the dashboard as it is, so it must read on its own. */
export type Actor =
  | { kind: 'admin'; adminId: string; label: string }
  | { kind: 'public'; label: string }
  | { kind: 'system'; label: string };

/** The connection pool or an open transaction. */
export type AuditSql = postgres.Sql | postgres.TransactionSql;

export interface AuditEntry {
  actor: Actor;
  /** Dotted verb, for example `reservation.create`. */
  action: string;
  /** Kind of record touched, for example `reservation`. */
  entityType: string;
  /** Id of that record, when there is one. */
  entityId?: string | null;
  /** One plain sentence for the dashboard. */
  summary: string;
  /** The fields that changed, as they were. */
  before?: unknown;
  /** The fields that changed, as they became. */
  after?: unknown;
  /** Salted hash from `src/lib/security`, never the address itself. */
  ipHash?: string | null;
}

function toJsonb(sql: AuditSql, value: unknown) {
  if (value === undefined || value === null) return null;
  // A round trip through JSON text leaves only what jsonb can hold: dates
  // become ISO strings, undefined fields disappear, bigint becomes a string.
  const text: string | undefined = JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'bigint' ? item.toString() : item,
  );
  if (text === undefined) return null;
  return sql.json(JSON.parse(text) as postgres.JSONValue);
}

export async function recordAudit(sql: AuditSql, entry: AuditEntry): Promise<void> {
  const { actor } = entry;
  await sql`
    insert into app.audit_log
      (actor_admin_id, actor_label, action, entity_type, entity_id, summary, before, after,
       ip_hash)
    values (
      ${actor.kind === 'admin' ? actor.adminId : null},
      ${actor.label},
      ${entry.action},
      ${entry.entityType},
      ${entry.entityId ?? null},
      ${entry.summary},
      ${toJsonb(sql, entry.before)},
      ${toJsonb(sql, entry.after)},
      ${entry.ipHash ?? null}
    )
  `;
}
