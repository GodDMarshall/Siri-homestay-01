import 'server-only';
import { z } from 'zod';
import { recordAudit, type Actor } from '@/lib/audit';
import { db } from '@/lib/db';
import { todayInTimeZone } from '@/lib/dates';
import { findHolders } from './availability';
import { ConflictError, NotFoundError, ValidationError } from './errors';
import { getProperty } from './property';
import { selectUnits } from './queries';
import { atomic, cleanIpHash, withTransaction, type Db, type Tx } from './sql';
import {
  UNIT_STATUSES,
  type AllocationHolder,
  type RoomType,
  type Unit,
  type UnitStatus,
} from './types';
import {
  hyphenCode,
  optionalText,
  parseInput,
  patchText,
  recordId,
  requiredText,
  wholeNumber,
} from './validation';

// Room types (what is sold) and units (the physical villas the calendar is
// drawn from). Rows are switched off, never deleted: reservations and the audit
// log refer to them.

// ---------------------------------------------------------------------------
// Room types
// ---------------------------------------------------------------------------

async function selectRoomTypes(
  sql: Db,
  filter: { id?: string; publishedOnly?: boolean },
): Promise<RoomType[]> {
  return sql<RoomType[]>`
    select
      rt.id,
      rt.property_id as "propertyId",
      rt.code,
      rt.name,
      rt.summary,
      rt.base_occupancy as "baseOccupancy",
      rt.max_occupancy as "maxOccupancy",
      rt.is_published as "isPublished",
      rt.sort_order as "sortOrder",
      (select count(*)::int from app.units u where u.room_type_id = rt.id) as "unitCount",
      (select count(*)::int from app.units u
        where u.room_type_id = rt.id and u.status = 'active') as "activeUnitCount",
      rt.created_at as "createdAt",
      rt.updated_at as "updatedAt"
    from app.room_types rt
    where true
      ${filter.id ? sql`and rt.id = ${filter.id}` : sql``}
      ${filter.publishedOnly ? sql`and rt.is_published` : sql``}
    order by rt.sort_order, rt.name, rt.code
  `;
}

/** Room types in display order, each with its number of units. */
export async function listRoomTypes(
  options: { publishedOnly?: boolean } = {},
  sql: Db = db(),
): Promise<RoomType[]> {
  return selectRoomTypes(sql, { publishedOnly: options.publishedOnly });
}

/** @throws NotFoundError */
export async function getRoomType(roomTypeId: string, sql: Db = db()): Promise<RoomType> {
  const id = parseInput(recordId('a room type'), roomTypeId);
  const roomType = (await selectRoomTypes(sql, { id }))[0];
  if (!roomType) throw new NotFoundError('room type', id);
  return roomType;
}

export interface CreateRoomTypeInput {
  /** Lower-case words joined by hyphens, unique in the property; cannot be changed later. */
  code: string;
  name: string;
  summary?: string | null;
  /** Guests included in the base rate; leave out until the owner confirms it. */
  baseOccupancy?: number | null;
  /** Most guests one unit sleeps; leave out until the owner confirms it. */
  maxOccupancy?: number | null;
  /** Defaults to false. */
  isPublished?: boolean;
  /** Defaults to 0. */
  sortOrder?: number;
}

export type UpdateRoomTypeInput = Partial<Omit<CreateRoomTypeInput, 'code'>>;

const occupancy = (label: string) => wholeNumber({ label, min: 1, max: 100 }).nullable().optional();

const createRoomTypeSchema = z.object({
  code: hyphenCode('the code'),
  name: requiredText({ label: 'a name', max: 80 }),
  summary: optionalText({ label: 'the summary', max: 500 }),
  baseOccupancy: occupancy('the base occupancy'),
  maxOccupancy: occupancy('the maximum occupancy'),
  isPublished: z.boolean({ error: 'Choose yes or no.' }).optional(),
  sortOrder: wholeNumber({ label: 'the sort order', min: -10_000, max: 10_000 }).optional(),
});

const updateRoomTypeSchema = z.object({
  name: requiredText({ label: 'a name', max: 80 }).optional(),
  summary: patchText({ label: 'the summary', max: 500 }),
  baseOccupancy: occupancy('the base occupancy'),
  maxOccupancy: occupancy('the maximum occupancy'),
  isPublished: z.boolean({ error: 'Choose yes or no.' }).optional(),
  sortOrder: wholeNumber({ label: 'the sort order', min: -10_000, max: 10_000 }).optional(),
});

function checkOccupancyOrder(base: number | null, max: number | null): void {
  if (base !== null && max !== null && max < base) {
    throw ValidationError.forField(
      'maxOccupancy',
      `The maximum occupancy cannot be lower than the base occupancy (${base}).`,
    );
  }
}

export const createRoomTypeInTx = atomic(async function createRoomTypeInTx(
  tx: Tx,
  input: CreateRoomTypeInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<RoomType> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(createRoomTypeSchema, input);
  const baseOccupancy = data.baseOccupancy ?? null;
  const maxOccupancy = data.maxOccupancy ?? null;
  checkOccupancyOrder(baseOccupancy, maxOccupancy);
  const property = await getProperty(tx);

  // "on conflict do nothing" turns a duplicate code into "no row" without
  // putting the caller's transaction into a failed state.
  const inserted = await tx<{ id: string }[]>`
    insert into app.room_types
      (property_id, code, name, summary, base_occupancy, max_occupancy, is_published, sort_order)
    values
      (${property.id}, ${data.code}, ${data.name}, ${data.summary}, ${baseOccupancy},
       ${maxOccupancy}, ${data.isPublished ?? false}, ${data.sortOrder ?? 0})
    on conflict on constraint room_types_property_code_key do nothing
    returning id
  `;
  const row = inserted[0];
  if (!row) {
    throw ValidationError.forField(
      'code',
      `Another room type already uses the code "${data.code}". Choose a different code.`,
    );
  }
  const roomType = await getRoomType(row.id, tx);
  await recordAudit(tx, {
    actor,
    action: 'room_type.create',
    entityType: 'room_type',
    entityId: roomType.id,
    summary: `Added room type "${roomType.name}" (${roomType.code}).`,
    after: {
      code: roomType.code,
      name: roomType.name,
      summary: roomType.summary,
      baseOccupancy: roomType.baseOccupancy,
      maxOccupancy: roomType.maxOccupancy,
      isPublished: roomType.isPublished,
      sortOrder: roomType.sortOrder,
    },
    ipHash: hash,
  });
  return roomType;
});

/**
 * Adds a room type. It starts unpublished unless `isPublished` is true.
 * @throws ValidationError (also when the code is already used).
 */
export async function createRoomType(
  input: CreateRoomTypeInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<RoomType> {
  return withTransaction((tx) => createRoomTypeInTx(tx, input, actor, ipHash));
}

export const updateRoomTypeInTx = atomic(async function updateRoomTypeInTx(
  tx: Tx,
  roomTypeId: string,
  input: UpdateRoomTypeInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<RoomType> {
  const hash = cleanIpHash(ipHash);
  const id = parseInput(recordId('a room type'), roomTypeId);
  const data = parseInput(updateRoomTypeSchema, input);

  const locked = await tx<{ id: string }[]>`
    select id from app.room_types where id = ${id} for update
  `;
  if (!locked[0]) throw new NotFoundError('room type', id);
  const current = await getRoomType(id, tx);

  const changes: Record<string, string | number | boolean | null> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const consider = (
    key: 'name' | 'summary' | 'baseOccupancy' | 'maxOccupancy' | 'isPublished' | 'sortOrder',
    column: string,
    value: string | number | boolean | null | undefined,
  ) => {
    if (value === undefined || value === current[key]) return;
    changes[column] = value;
    before[key] = current[key];
    after[key] = value;
  };
  consider('name', 'name', data.name);
  consider('summary', 'summary', data.summary);
  consider('baseOccupancy', 'base_occupancy', data.baseOccupancy);
  consider('maxOccupancy', 'max_occupancy', data.maxOccupancy);
  consider('isPublished', 'is_published', data.isPublished);
  consider('sortOrder', 'sort_order', data.sortOrder);

  checkOccupancyOrder(
    data.baseOccupancy === undefined ? current.baseOccupancy : data.baseOccupancy,
    data.maxOccupancy === undefined ? current.maxOccupancy : data.maxOccupancy,
  );
  if (Object.keys(changes).length === 0) return current;

  await tx`update app.room_types set ${tx(changes)} where id = ${id}`;
  await recordAudit(tx, {
    actor,
    action: 'room_type.update',
    entityType: 'room_type',
    entityId: id,
    summary: `Changed room type "${current.name}": ${Object.keys(after).join(', ')}.`,
    before,
    after,
    ipHash: hash,
  });
  return getRoomType(id, tx);
});

/**
 * Changes a room type. Only the fields given are changed; the code is fixed.
 * @throws NotFoundError, ValidationError
 */
export async function updateRoomType(
  roomTypeId: string,
  input: UpdateRoomTypeInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<RoomType> {
  return withTransaction((tx) => updateRoomTypeInTx(tx, roomTypeId, input, actor, ipHash));
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

const unitFilterSchema = z.object({
  roomTypeId: recordId('a room type').optional(),
  status: z.enum(UNIT_STATUSES, { error: 'Choose a unit status.' }).optional(),
});

/** Units in display order. Out-of-service units are included unless a status is asked for. */
export async function listUnits(
  options: { roomTypeId?: string; status?: UnitStatus } = {},
  sql: Db = db(),
): Promise<Unit[]> {
  const filter = parseInput(unitFilterSchema, options);
  return selectUnits(sql, filter);
}

/** @throws NotFoundError */
export async function getUnit(unitId: string, sql: Db = db()): Promise<Unit> {
  const id = parseInput(recordId('a unit'), unitId);
  const unit = (await selectUnits(sql, { id }))[0];
  if (!unit) throw new NotFoundError('unit', id);
  return unit;
}

/** The units with the given ids, in display order. Ids that match nothing are left out. */
export async function getUnitsByIds(unitIds: readonly string[], sql: Db = db()): Promise<Unit[]> {
  const ids = parseInput(z.array(recordId('a unit')), unitIds);
  if (ids.length === 0) return [];
  return selectUnits(sql, { ids });
}

export interface CreateUnitInput {
  roomTypeId: string;
  /** Lower-case words joined by hyphens, unique in the property; cannot be changed later. */
  code: string;
  name: string;
  /** Defaults to 0. */
  sortOrder?: number;
  /** The owner's private notes. */
  notes?: string | null;
}

export interface UpdateUnitInput {
  name?: string;
  roomTypeId?: string;
  sortOrder?: number;
  notes?: string | null;
}

const createUnitSchema = z.object({
  roomTypeId: recordId('a room type'),
  code: hyphenCode('the code'),
  name: requiredText({ label: 'a name', max: 80 }),
  sortOrder: wholeNumber({ label: 'the sort order', min: -10_000, max: 10_000 }).optional(),
  notes: optionalText({ label: 'the notes', max: 2000 }),
});

const updateUnitSchema = z.object({
  name: requiredText({ label: 'a name', max: 80 }).optional(),
  roomTypeId: recordId('a room type').optional(),
  sortOrder: wholeNumber({ label: 'the sort order', min: -10_000, max: 10_000 }).optional(),
  notes: patchText({ label: 'the notes', max: 2000 }),
});

async function requireRoomTypeOfProperty(tx: Tx, roomTypeId: string, propertyId: string) {
  const rows = await tx<{ id: string }[]>`
    select id from app.room_types where id = ${roomTypeId} and property_id = ${propertyId}
  `;
  if (!rows[0]) {
    throw ValidationError.forField(
      'roomTypeId',
      'That room type no longer exists. Choose another one.',
    );
  }
}

export const createUnitInTx = atomic(async function createUnitInTx(
  tx: Tx,
  input: CreateUnitInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<Unit> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(createUnitSchema, input);
  const property = await getProperty(tx);
  await requireRoomTypeOfProperty(tx, data.roomTypeId, property.id);

  const inserted = await tx<{ id: string }[]>`
    insert into app.units (property_id, room_type_id, code, name, status, sort_order, notes)
    values
      (${property.id}, ${data.roomTypeId}, ${data.code}, ${data.name}, 'active',
       ${data.sortOrder ?? 0}, ${data.notes})
    on conflict on constraint units_property_code_key do nothing
    returning id
  `;
  const row = inserted[0];
  if (!row) {
    throw ValidationError.forField(
      'code',
      `Another unit already uses the code "${data.code}". Choose a different code.`,
    );
  }
  const unit = await getUnit(row.id, tx);
  await recordAudit(tx, {
    actor,
    action: 'unit.create',
    entityType: 'unit',
    entityId: unit.id,
    summary: `Added unit "${unit.name}" (${unit.code}).`,
    after: {
      code: unit.code,
      name: unit.name,
      roomTypeCode: unit.roomTypeCode,
      status: unit.status,
      sortOrder: unit.sortOrder,
      notes: unit.notes,
    },
    ipHash: hash,
  });
  return unit;
});

/**
 * Adds a unit, in service. It appears on the calendar straight away.
 * @throws ValidationError (also when the code is already used or the room type is gone).
 */
export async function createUnit(
  input: CreateUnitInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<Unit> {
  return withTransaction((tx) => createUnitInTx(tx, input, actor, ipHash));
}

export const updateUnitInTx = atomic(async function updateUnitInTx(
  tx: Tx,
  unitId: string,
  input: UpdateUnitInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<Unit> {
  const hash = cleanIpHash(ipHash);
  const id = parseInput(recordId('a unit'), unitId);
  const data = parseInput(updateUnitSchema, input);

  const locked = await tx<{ id: string }[]>`select id from app.units where id = ${id} for update`;
  if (!locked[0]) throw new NotFoundError('unit', id);
  const current = await getUnit(id, tx);

  const changes: Record<string, string | number | null> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const consider = (
    key: 'name' | 'roomTypeId' | 'sortOrder' | 'notes',
    column: string,
    value: string | number | null | undefined,
  ) => {
    if (value === undefined || value === current[key]) return;
    changes[column] = value;
    before[key] = current[key];
    after[key] = value;
  };
  consider('name', 'name', data.name);
  consider('roomTypeId', 'room_type_id', data.roomTypeId);
  consider('sortOrder', 'sort_order', data.sortOrder);
  consider('notes', 'notes', data.notes);
  if (Object.keys(changes).length === 0) return current;

  if (data.roomTypeId !== undefined && data.roomTypeId !== current.roomTypeId) {
    await requireRoomTypeOfProperty(tx, data.roomTypeId, current.propertyId);
  }
  await tx`update app.units set ${tx(changes)} where id = ${id}`;
  await recordAudit(tx, {
    actor,
    action: 'unit.update',
    entityType: 'unit',
    entityId: id,
    summary: `Changed unit "${current.name}": ${Object.keys(after).join(', ')}.`,
    before,
    after,
    ipHash: hash,
  });
  return getUnit(id, tx);
});

/**
 * Changes a unit's name, room type, sort order or notes. The code is fixed and
 * the status has its own function, `setUnitStatus`.
 * @throws NotFoundError, ValidationError
 */
export async function updateUnit(
  unitId: string,
  input: UpdateUnitInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<Unit> {
  return withTransaction((tx) => updateUnitInTx(tx, unitId, input, actor, ipHash));
}

export interface SetUnitStatusInput {
  status: UnitStatus;
  /**
   * Taking a unit out of service does not cancel what it already holds. Without
   * this flag the change is refused while the unit holds stays or blocks from
   * today on; with it, the change goes ahead and the result lists what the unit
   * still holds, for the owner to move or cancel.
   */
  allowExistingAllocations?: boolean;
}

export interface SetUnitStatusResult {
  unit: Unit;
  /**
   * What the unit still holds from today on, earliest first. Always empty when
   * the unit was put back in service.
   */
  heldAllocations: AllocationHolder[];
}

const setUnitStatusSchema = z.object({
  status: z.enum(UNIT_STATUSES, { error: 'Choose "active" or "out of service".' }),
  allowExistingAllocations: z.boolean().optional(),
});

export const setUnitStatusInTx = atomic(async function setUnitStatusInTx(
  tx: Tx,
  unitId: string,
  input: SetUnitStatusInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<SetUnitStatusResult> {
  const hash = cleanIpHash(ipHash);
  const id = parseInput(recordId('a unit'), unitId);
  const data = parseInput(setUnitStatusSchema, input);

  // The row lock makes a stay that is being written on this unit right now
  // wait for this change, or this change wait for it: the trigger that guards
  // allocations reads the unit row with FOR SHARE.
  const locked = await tx<{ id: string }[]>`select id from app.units where id = ${id} for update`;
  if (!locked[0]) throw new NotFoundError('unit', id);
  const current = await getUnit(id, tx);

  if (current.status === data.status) {
    return { unit: current, heldAllocations: [] };
  }

  let heldAllocations: AllocationHolder[] = [];
  if (data.status === 'out_of_service') {
    const property = await getProperty(tx);
    const today = todayInTimeZone(property.timezone);
    heldAllocations = await findHolders({ unitIds: [id], from: today }, tx);
    if (heldAllocations.length > 0 && !data.allowExistingAllocations) {
      const count = heldAllocations.length;
      throw new ConflictError(
        'unit_has_future_allocations',
        `${current.name} still holds ${count} ${count === 1 ? 'stay or block' : 'stays or blocks'} from today on. Move or cancel ${count === 1 ? 'it' : 'them'} first, or confirm that ${current.name} should go out of service anyway: what it holds will stay in place.`,
        { unit: { id: current.id, code: current.code, name: current.name }, heldAllocations },
      );
    }
  }

  await tx`update app.units set status = ${data.status} where id = ${id}`;
  await recordAudit(tx, {
    actor,
    action: 'unit.status',
    entityType: 'unit',
    entityId: id,
    summary:
      data.status === 'out_of_service'
        ? `Took ${current.name} out of service${heldAllocations.length > 0 ? ` while it still holds ${heldAllocations.length} stay(s) or block(s)` : ''}.`
        : `Put ${current.name} back in service.`,
    before: { status: current.status },
    after: {
      status: data.status,
      ...(heldAllocations.length > 0
        ? {
            stillHeld: heldAllocations.map((holder) => ({
              kind: holder.kind,
              startsOn: holder.startsOn,
              endsOn: holder.endsOn,
              reservation: holder.reservation?.reference ?? null,
            })),
          }
        : {}),
    },
    ipHash: hash,
  });
  return { unit: await getUnit(id, tx), heldAllocations };
});

/**
 * Takes a unit out of service or puts it back.
 *
 * An out-of-service unit takes no new stays or blocks, but keeps the ones it
 * has. So the change is refused with a ConflictError
 * (`unit_has_future_allocations`, whose `details.heldAllocations` lists them)
 * while the unit holds anything from today on, unless
 * `allowExistingAllocations` is true.
 *
 * @throws NotFoundError, ValidationError, ConflictError
 */
export async function setUnitStatus(
  unitId: string,
  input: SetUnitStatusInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<SetUnitStatusResult> {
  return withTransaction((tx) => setUnitStatusInTx(tx, unitId, input, actor, ipHash));
}
