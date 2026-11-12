import 'server-only';
import { UnitUnavailableError, ValidationError } from './errors';
import { selectHolders, selectUnits } from './queries';
import { isPgError, NO_OVERLAP_CONSTRAINT, PG, pgErrorOf, withSavepoint, type Tx } from './sql';
import type { DateRange, Unit, UnitRef } from './types';

// The one place where rows of app.stay_allocations are written, shared by
// reservations and blocks. Not part of the public API.
//
// The database decides whether a unit can be held: the exclusion constraint
// stay_allocations_no_overlap refuses a second active hold on any night
// (SQLSTATE 23P01), also when two people save at the same instant. Nothing here
// checks availability first, because a check before the write proves nothing
// about the moment of the write. Instead the write is attempted, and a refusal
// is turned into a UnitUnavailableError that says what is in the way.

function toRef(unit: UnitRef): UnitRef {
  return { id: unit.id, code: unit.code, name: unit.name };
}

/**
 * Loads the units with these ids and checks that each exists and belongs to
 * the property.
 * @throws ValidationError under `field` when an id matches nothing.
 */
export async function requireUnits(
  tx: Tx,
  unitIds: readonly string[],
  propertyId: string,
  field = 'unitIds',
): Promise<Unit[]> {
  const units = await selectUnits(tx, { ids: unitIds });
  const found = new Set(
    units.filter((unit) => unit.propertyId === propertyId).map((unit) => unit.id),
  );
  if (unitIds.some((id) => !found.has(id))) {
    throw ValidationError.forField(
      field,
      'One of the villas chosen no longer exists. Reload the page and choose again.',
    );
  }
  return units;
}

/** @throws UnitUnavailableError when one of the units is out of service. */
export function requireInService(units: readonly Unit[], range: DateRange): void {
  const outOfService = units.find((unit) => unit.status === 'out_of_service');
  if (outOfService) {
    throw new UnitUnavailableError({
      reason: 'out_of_service',
      unit: toRef(outOfService),
      requested: range,
    });
  }
}

/** The unit id PostgreSQL names in the detail of an exclusion violation. */
function unitIdFromDetail(detail: string | undefined): string | null {
  const match = detail ? /=\(([0-9a-f-]{36}),/i.exec(detail) : null;
  return match?.[1] ?? null;
}

export interface HoldContext {
  /** The units the write may put a hold on. */
  units: readonly UnitRef[];
  /** The nights asked for. */
  range: DateRange;
  /** The reservation being changed: its own rows are not a conflict. */
  excludeReservationId?: string;
}

/**
 * Runs `write` (INSERTs or UPDATEs on app.stay_allocations, and whatever must
 * succeed or fail together with them) inside a savepoint.
 *
 * When the database refuses the write because a night is already held, or
 * because a unit is out of service, everything `write` did is undone, the
 * surrounding transaction stays usable, and a UnitUnavailableError is thrown
 * that names the unit, the nights asked for and what holds them. Any other
 * error passes through untouched.
 */
export async function holdUnits<T>(
  tx: Tx,
  context: HoldContext,
  write: (sp: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await withSavepoint(tx, write);
  } catch (error) {
    const unitIds = context.units.map((unit) => unit.id);

    if (isPgError(error, PG.exclusionViolation, NO_OVERLAP_CONSTRAINT)) {
      // Writers of allocations queue, so by now the hold that won is committed
      // and this read sees it.
      const conflicts = await selectHolders(tx, {
        unitIds,
        overlapping: context.range,
        excludeReservationId: context.excludeReservationId,
      });
      const namedId = unitIdFromDetail(pgErrorOf(error)?.detail);
      const unit =
        conflicts[0]?.unit ?? context.units.find((candidate) => candidate.id === namedId) ?? null;
      throw new UnitUnavailableError({
        reason: 'taken',
        unit: unit ? toRef(unit) : null,
        requested: context.range,
        conflicts,
      });
    }

    if (isPgError(error, PG.unitOutOfService)) {
      const units = await selectUnits(tx, { ids: unitIds });
      const outOfService = units.find((unit) => unit.status === 'out_of_service');
      throw new UnitUnavailableError({
        reason: 'out_of_service',
        unit: outOfService ? toRef(outOfService) : null,
        requested: context.range,
      });
    }

    throw error;
  }
}

/** Unit ids in a fixed order, so that two writers always take row locks in the same order. */
export function inLockOrder(unitIds: readonly string[]): string[] {
  return [...unitIds].sort();
}
