import 'server-only';
import { z } from 'zod';
import { recordAudit, type Actor } from '@/lib/audit';
import { db } from '@/lib/db';
import { formatDateRange, type CalendarDate } from '@/lib/dates';
import { holdUnits, inLockOrder, requireInService, requireUnits } from './allocations';
import { NotFoundError } from './errors';
import { getProperty } from './property';
import { checkBlockDates } from './rules';
import { adminIdOf, atomic, cleanIpHash, withTransaction, type Db, type Tx } from './sql';
import type { Block, DateRange } from './types';
import {
  calendarDate,
  parseInput,
  recordId,
  requiredText,
  throwIfFieldErrors,
  unitIdList,
} from './validation';

// Manual blocks: nights the owner closes on a unit (maintenance, family use).
// A block is a row of app.stay_allocations with kind 'block', so it takes part
// in the same overlap rule as reservations: a block cannot be placed over a
// stay, and a stay cannot be entered over a block.

function blockColumns(sql: Db) {
  return sql`
    a.id,
    jsonb_build_object('id', u.id, 'code', u.code, 'name', u.name) as unit,
    a.starts_on::text as "startsOn",
    a.ends_on::text as "endsOn",
    (a.ends_on - a.starts_on) as nights,
    coalesce(a.reason, '') as reason,
    a.is_active as "isActive",
    a.created_by as "createdBy",
    a.created_at as "createdAt",
    a.updated_at as "updatedAt"
  `;
}

export interface ListBlocksFilter {
  /** Blocks that cover at least one night of this half-open range. */
  range?: DateRange;
  unitId?: string;
  /** Also list blocks that have been removed. Defaults to false. */
  includeRemoved?: boolean;
}

const listSchema = z.object({
  range: z
    .object({ startsOn: calendarDate('a start date'), endsOn: calendarDate('an end date') })
    .optional(),
  unitId: recordId('a unit').optional(),
  includeRemoved: z.boolean().optional(),
});

/** Blocks, earliest first. One query. */
export async function listBlocks(filter: ListBlocksFilter = {}, sql: Db = db()): Promise<Block[]> {
  const parsed = parseInput(listSchema, filter);
  const range = parsed.range;
  return sql<Block[]>`
    select ${blockColumns(sql)}
    from app.stay_allocations a
    join app.units u on u.id = a.unit_id
    where a.kind = 'block'
      ${parsed.includeRemoved ? sql`` : sql`and a.is_active`}
      ${parsed.unitId ? sql`and a.unit_id = ${parsed.unitId}` : sql``}
      ${
        range
          ? sql`and a.starts_on < ${range.endsOn}::date and a.ends_on > ${range.startsOn}::date`
          : sql``
      }
    order by a.starts_on, u.sort_order, u.code, a.id
  `;
}

/** @throws NotFoundError when there is no block with this id. */
export async function getBlock(blockId: string, sql: Db = db()): Promise<Block> {
  const id = parseInput(recordId('a block'), blockId);
  const rows = await sql<Block[]>`
    select ${blockColumns(sql)}
    from app.stay_allocations a
    join app.units u on u.id = a.unit_id
    where a.id = ${id} and a.kind = 'block'
  `;
  const block = rows[0];
  if (!block) throw new NotFoundError('block', id);
  return block;
}

export interface CreateBlockInput {
  /** One or more units; each gets its own block for the same nights. */
  unitIds: readonly string[];
  /** First night closed. */
  startsOn: CalendarDate;
  /** Exclusive: the day the units are free again. */
  endsOn: CalendarDate;
  /** Why the nights are closed. Shown on the calendar. */
  reason: string;
}

const createSchema = z.object({
  unitIds: unitIdList(),
  startsOn: calendarDate('a start date'),
  endsOn: calendarDate('an end date'),
  reason: requiredText({ label: 'a reason for the block', max: 200 }),
});

export const createBlockInTx = atomic(async function createBlockInTx(
  tx: Tx,
  input: CreateBlockInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<Block[]> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(createSchema, input);
  throwIfFieldErrors(checkBlockDates(data));
  const property = await getProperty(tx);
  const units = await requireUnits(tx, data.unitIds, property.id);
  const range: DateRange = { startsOn: data.startsOn, endsOn: data.endsOn };
  requireInService(units, range);

  const createdBy = adminIdOf(actor);
  const rows = inLockOrder(units.map((unit) => unit.id)).map((unitId) => ({
    unit_id: unitId,
    kind: 'block',
    starts_on: data.startsOn,
    ends_on: data.endsOn,
    reason: data.reason,
    is_active: true,
    created_by: createdBy,
  }));
  const inserted = await holdUnits(tx, { units, range }, async (sp) => {
    const result = await sp`
      insert into app.stay_allocations
        ${sp(rows, 'unit_id', 'kind', 'starts_on', 'ends_on', 'reason', 'is_active', 'created_by')}
      returning id
    `;
    return result.map((row) => String(row.id));
  });

  const blocks = await tx<Block[]>`
    select ${blockColumns(tx)}
    from app.stay_allocations a
    join app.units u on u.id = a.unit_id
    where a.id = any(${inserted})
    order by u.sort_order, u.name, u.code
  `;
  for (const block of blocks) {
    await recordAudit(tx, {
      actor,
      action: 'block.create',
      entityType: 'block',
      entityId: block.id,
      summary: `Blocked ${block.unit.name} for ${formatDateRange(block.startsOn, block.endsOn)}: ${block.reason}.`,
      after: {
        unit: block.unit.code,
        startsOn: block.startsOn,
        endsOn: block.endsOn,
        reason: block.reason,
      },
      ipHash: hash,
    });
  }
  return blocks;
});

/**
 * Closes the given nights on one or more units, all or nothing. Returns one
 * block per unit.
 *
 * If any of the units is already held on any of the nights (by a reservation,
 * another block or an external hold) nothing is saved and UnitUnavailableError
 * says which unit and what holds it. A unit that is out of service cannot be
 * blocked: it takes no stays anyway.
 *
 * @throws ValidationError, UnitUnavailableError
 */
export async function createBlock(
  input: CreateBlockInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<Block[]> {
  return withTransaction((tx) => createBlockInTx(tx, input, actor, ipHash));
}

export const removeBlockInTx = atomic(async function removeBlockInTx(
  tx: Tx,
  blockId: string,
  actor: Actor,
  ipHash?: string | null,
): Promise<Block> {
  const hash = cleanIpHash(ipHash);
  const id = parseInput(recordId('a block'), blockId);
  const locked = await tx<{ isActive: boolean }[]>`
    select a.is_active as "isActive"
    from app.stay_allocations a
    where a.id = ${id} and a.kind = 'block'
    for update
  `;
  const current = locked[0];
  if (!current) throw new NotFoundError('block', id);
  if (!current.isActive) return getBlock(id, tx);

  await tx`update app.stay_allocations set is_active = false where id = ${id}`;
  const block = await getBlock(id, tx);
  await recordAudit(tx, {
    actor,
    action: 'block.remove',
    entityType: 'block',
    entityId: id,
    summary: `Removed the block on ${block.unit.name} for ${formatDateRange(block.startsOn, block.endsOn)}. Those nights are free again.`,
    before: {
      isActive: true,
      unit: block.unit.code,
      startsOn: block.startsOn,
      endsOn: block.endsOn,
      reason: block.reason,
    },
    after: { isActive: false },
    ipHash: hash,
  });
  return block;
});

/**
 * Lifts a block: its nights are free again. The row is kept, switched off, as
 * history. Removing a block that was already removed changes nothing and is
 * not an error.
 *
 * @throws NotFoundError
 */
export async function removeBlock(
  blockId: string,
  actor: Actor,
  ipHash?: string | null,
): Promise<Block> {
  return withTransaction((tx) => removeBlockInTx(tx, blockId, actor, ipHash));
}
