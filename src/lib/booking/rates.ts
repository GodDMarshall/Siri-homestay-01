import 'server-only';
import { z } from 'zod';
import { recordAudit, type Actor } from '@/lib/audit';
import { db } from '@/lib/db';
import { compareDates } from '@/lib/dates';
import { NotFoundError, ValidationError } from './errors';
import { getProperty } from './property';
import { atomic, cleanIpHash, withTransaction, type Db, type Tx } from './sql';
import { RATE_BASES, type RateBasis, type RatePlan } from './types';
import {
  calendarDate,
  optionalText,
  parseInput,
  patchText,
  recordId,
  requiredText,
  wholeNumber,
} from './validation';

// Rate plans: tariffs the owner keeps for reference and quoting. A plan is a
// draft until it is published. Publishing is a statement by the owner that the
// figure is current; whether and where a published rate is shown is decided by
// whoever builds the page, and the public site shows no prices in Phase 1.

const MAX_AMOUNT_MINOR = 2_147_483_647;

function ratePlanColumns(sql: Db) {
  return sql`
    rp.id,
    rp.property_id as "propertyId",
    rp.room_type_id as "roomTypeId",
    rt.name as "roomTypeName",
    rp.name,
    rp.basis,
    rp.amount_minor as "amountMinor",
    rp.currency,
    rp.includes,
    rp.conditions,
    rp.source_note as "sourceNote",
    rp.is_published as "isPublished",
    rp.valid_from::text as "validFrom",
    rp.valid_to::text as "validTo",
    rp.created_at as "createdAt",
    rp.updated_at as "updatedAt"
  `;
}

async function selectRatePlans(
  sql: Db,
  filter: { id?: string; publishedOnly?: boolean; roomTypeId?: string; forUpdate?: boolean },
): Promise<RatePlan[]> {
  return sql<RatePlan[]>`
    select ${ratePlanColumns(sql)}
    from app.rate_plans rp
    left join app.room_types rt on rt.id = rp.room_type_id
    where true
      ${filter.id ? sql`and rp.id = ${filter.id}` : sql``}
      ${filter.publishedOnly ? sql`and rp.is_published` : sql``}
      ${filter.roomTypeId ? sql`and rp.room_type_id = ${filter.roomTypeId}` : sql``}
    order by rp.is_published desc, rp.name, rp.created_at, rp.id
    ${filter.forUpdate ? sql`for update of rp` : sql``}
  `;
}

const listSchema = z.object({
  publishedOnly: z.boolean().optional(),
  roomTypeId: recordId('a room type').optional(),
});

/** Rate plans, published ones first, then by name. */
export async function listRatePlans(
  options: { publishedOnly?: boolean; roomTypeId?: string } = {},
  sql: Db = db(),
): Promise<RatePlan[]> {
  return selectRatePlans(sql, parseInput(listSchema, options));
}

/** @throws NotFoundError */
export async function getRatePlan(ratePlanId: string, sql: Db = db()): Promise<RatePlan> {
  const id = parseInput(recordId('a rate plan'), ratePlanId);
  const plan = (await selectRatePlans(sql, { id }))[0];
  if (!plan) throw new NotFoundError('rate plan', id);
  return plan;
}

export interface CreateRatePlanInput {
  name: string;
  basis: RateBasis;
  /** In paise: 600000 is Rs 6,000. */
  amountMinor: number;
  /** Null or left out: the rate is not tied to one room type. */
  roomTypeId?: string | null;
  /** What the price covers, in the owner's words. */
  includes?: string | null;
  /** When the rate applies (days of the week, group size and so on). */
  conditions?: string | null;
  /** Where the figure came from and how far it can be trusted. */
  sourceNote?: string | null;
  /** First day the rate applies; null for no start limit. */
  validFrom?: string | null;
  /** Last day the rate applies, inclusive; null for no end limit. */
  validTo?: string | null;
}

/** Fields left out stay as they are; null or blank clears an optional one. */
export type UpdateRatePlanInput = Partial<CreateRatePlanInput>;

const blankToNull = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

const amountField = wholeNumber({
  label: 'the amount',
  min: 0,
  max: MAX_AMOUNT_MINOR,
  tooSmall: 'The amount cannot be negative.',
  tooBig: 'That amount is too large to record.',
});
const basisField = z.enum(RATE_BASES, { error: 'Choose per person or per villa, per night.' });
const nullableDate = (label: string) =>
  z.preprocess(blankToNull, calendarDate(label).nullable().optional());
const nullableRoomType = z.preprocess(blankToNull, recordId('a room type').nullable().optional());

const createSchema = z.object({
  name: requiredText({ label: 'a name', max: 120 }),
  basis: basisField,
  amountMinor: amountField,
  roomTypeId: nullableRoomType,
  includes: optionalText({ label: 'what the rate includes', max: 1000 }),
  conditions: optionalText({ label: 'the conditions', max: 1000 }),
  sourceNote: optionalText({ label: 'the source note', max: 1000 }),
  validFrom: nullableDate('a first day'),
  validTo: nullableDate('a last day'),
});

const updateSchema = z.object({
  name: requiredText({ label: 'a name', max: 120 }).optional(),
  basis: basisField.optional(),
  amountMinor: amountField.optional(),
  roomTypeId: nullableRoomType,
  includes: patchText({ label: 'what the rate includes', max: 1000 }),
  conditions: patchText({ label: 'the conditions', max: 1000 }),
  sourceNote: patchText({ label: 'the source note', max: 1000 }),
  validFrom: nullableDate('a first day'),
  validTo: nullableDate('a last day'),
});

function checkValidity(validFrom: string | null, validTo: string | null): void {
  if (validFrom !== null && validTo !== null && compareDates(validTo, validFrom) < 0) {
    throw ValidationError.forField('validTo', 'The last day cannot be before the first day.');
  }
}

async function requireRoomType(tx: Tx, roomTypeId: string | null, propertyId: string) {
  if (roomTypeId === null) return;
  const rows = await tx<{ id: string }[]>`
    select id from app.room_types where id = ${roomTypeId} and property_id = ${propertyId}
  `;
  if (!rows[0]) {
    throw ValidationError.forField(
      'roomTypeId',
      'That room type no longer exists. Choose another one, or none.',
    );
  }
}

async function requireRatePlan(tx: Tx, ratePlanId: string): Promise<RatePlan> {
  const plan = (await selectRatePlans(tx, { id: ratePlanId }))[0];
  if (!plan) throw new NotFoundError('rate plan', ratePlanId);
  return plan;
}

export const createRatePlanInTx = atomic(async function createRatePlanInTx(
  tx: Tx,
  input: CreateRatePlanInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<RatePlan> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(createSchema, input);
  const validFrom = data.validFrom ?? null;
  const validTo = data.validTo ?? null;
  const roomTypeId = data.roomTypeId ?? null;
  checkValidity(validFrom, validTo);
  const property = await getProperty(tx);
  await requireRoomType(tx, roomTypeId, property.id);

  const inserted = await tx<{ id: string }[]>`
    insert into app.rate_plans
      (property_id, room_type_id, name, basis, amount_minor, currency, includes, conditions,
       source_note, is_published, valid_from, valid_to)
    values
      (${property.id}, ${roomTypeId}, ${data.name}, ${data.basis}, ${data.amountMinor},
       ${property.currency}, ${data.includes}, ${data.conditions}, ${data.sourceNote}, false,
       ${validFrom}, ${validTo})
    returning id
  `;
  const row = inserted[0];
  if (!row) throw new Error('The rate plan could not be saved.');
  const plan = await requireRatePlan(tx, row.id);
  await recordAudit(tx, {
    actor,
    action: 'rate_plan.create',
    entityType: 'rate_plan',
    entityId: plan.id,
    summary: `Added draft rate plan "${plan.name}".`,
    after: {
      name: plan.name,
      basis: plan.basis,
      amountMinor: plan.amountMinor,
      currency: plan.currency,
      roomTypeId: plan.roomTypeId,
      includes: plan.includes,
      conditions: plan.conditions,
      sourceNote: plan.sourceNote,
      validFrom: plan.validFrom,
      validTo: plan.validTo,
      isPublished: false,
    },
    ipHash: hash,
  });
  return plan;
});

/**
 * Adds a rate plan as a draft (unpublished), in the property's currency.
 * @throws ValidationError
 */
export async function createRatePlan(
  input: CreateRatePlanInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<RatePlan> {
  return withTransaction((tx) => createRatePlanInTx(tx, input, actor, ipHash));
}

const PLAN_COLUMNS = {
  name: 'name',
  basis: 'basis',
  amountMinor: 'amount_minor',
  roomTypeId: 'room_type_id',
  includes: 'includes',
  conditions: 'conditions',
  sourceNote: 'source_note',
  validFrom: 'valid_from',
  validTo: 'valid_to',
} as const;

type PlanKey = keyof typeof PLAN_COLUMNS;
const PLAN_KEYS = Object.keys(PLAN_COLUMNS) as PlanKey[];

export const updateRatePlanInTx = atomic(async function updateRatePlanInTx(
  tx: Tx,
  ratePlanId: string,
  input: UpdateRatePlanInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<RatePlan> {
  const hash = cleanIpHash(ipHash);
  const id = parseInput(recordId('a rate plan'), ratePlanId);
  const data = parseInput(updateSchema, input);

  const current = (await selectRatePlans(tx, { id, forUpdate: true }))[0];
  if (!current) throw new NotFoundError('rate plan', id);

  const changes: Record<string, string | number | null> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const key of PLAN_KEYS) {
    const value = data[key];
    if (value === undefined || value === current[key]) continue;
    changes[PLAN_COLUMNS[key]] = value;
    before[key] = current[key];
    after[key] = value;
  }

  checkValidity(
    data.validFrom === undefined ? current.validFrom : data.validFrom,
    data.validTo === undefined ? current.validTo : data.validTo,
  );
  if (Object.keys(changes).length === 0) return current;
  if ('roomTypeId' in after) {
    await requireRoomType(tx, data.roomTypeId ?? null, current.propertyId);
  }

  await tx`update app.rate_plans set ${tx(changes)} where id = ${id}`;
  await recordAudit(tx, {
    actor,
    action: 'rate_plan.update',
    entityType: 'rate_plan',
    entityId: id,
    summary: `Changed rate plan "${current.name}": ${Object.keys(after).join(', ')}.`,
    before,
    after,
    ipHash: hash,
  });
  return requireRatePlan(tx, id);
});

/**
 * Changes a rate plan. Only the fields given are changed. Whether it is
 * published does not change here: see `setRatePlanPublished`.
 * @throws NotFoundError, ValidationError
 */
export async function updateRatePlan(
  ratePlanId: string,
  input: UpdateRatePlanInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<RatePlan> {
  return withTransaction((tx) => updateRatePlanInTx(tx, ratePlanId, input, actor, ipHash));
}

export const setRatePlanPublishedInTx = atomic(async function setRatePlanPublishedInTx(
  tx: Tx,
  ratePlanId: string,
  published: boolean,
  actor: Actor,
  ipHash?: string | null,
): Promise<RatePlan> {
  const hash = cleanIpHash(ipHash);
  const id = parseInput(recordId('a rate plan'), ratePlanId);
  const isPublished = parseInput(z.boolean({ error: 'Choose published or draft.' }), published);

  const current = (await selectRatePlans(tx, { id, forUpdate: true }))[0];
  if (!current) throw new NotFoundError('rate plan', id);
  if (current.isPublished === isPublished) return current;

  await tx`update app.rate_plans set is_published = ${isPublished} where id = ${id}`;
  await recordAudit(tx, {
    actor,
    action: isPublished ? 'rate_plan.publish' : 'rate_plan.unpublish',
    entityType: 'rate_plan',
    entityId: id,
    summary: isPublished
      ? `Published rate plan "${current.name}".`
      : `Withdrew rate plan "${current.name}": it is a draft again.`,
    before: { isPublished: current.isPublished },
    after: { isPublished },
    ipHash: hash,
  });
  return requireRatePlan(tx, id);
});

/**
 * Publishes a rate plan (`true`) or makes it a draft again (`false`).
 * Publishing a plan that is already published changes nothing.
 * @throws NotFoundError
 */
export async function setRatePlanPublished(
  ratePlanId: string,
  published: boolean,
  actor: Actor,
  ipHash?: string | null,
): Promise<RatePlan> {
  return withTransaction((tx) =>
    setRatePlanPublishedInTx(tx, ratePlanId, published, actor, ipHash),
  );
}

/** Publishes a draft rate plan. Shorthand for `setRatePlanPublished(id, true, ...)`. */
export async function publishRatePlan(
  ratePlanId: string,
  actor: Actor,
  ipHash?: string | null,
): Promise<RatePlan> {
  return setRatePlanPublished(ratePlanId, true, actor, ipHash);
}
