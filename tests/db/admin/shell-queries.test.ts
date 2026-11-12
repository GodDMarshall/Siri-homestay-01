// The read-only queries of the dashboard's frame, against a real PostgreSQL:
// the history (app.audit_log) with its filters and paging, the history of one
// record, and the small reads behind the Today screen.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { listAuditLog, listRecordHistory } from '@/lib/admin/audit-log';
import { getTodayView, listWaitingEnquiries, recordsEverKept } from '@/lib/admin/today';
import { recordAudit, type Actor } from '@/lib/audit';
import { createBlock, createEnquiry, createReservation, setEnquiryStatus } from '@/lib/booking';
import { db } from '@/lib/db';
import { seedDemoData } from '../../../db/seed/seed-demo';
import { day, resetBookingData, villaIds } from '../booking/helpers';
import { closeDb, fakeIpHash, insertAdmin, resetData } from '../platform/helpers';

const SYSTEM: Actor = { kind: 'system', label: 'Shell tests' };
const VISITOR: Actor = { kind: 'public', label: 'Website visitor' };

let owner: Actor & { kind: 'admin' };
let manager: Actor & { kind: 'admin' };

/** Writes an audit entry dated as given (the table accepts inserts only, so tests may date them). */
async function auditAt(
  at: string,
  entry: {
    action: string;
    entityType: string;
    entityId?: string | null;
    actor?: Actor;
    summary?: string;
  },
): Promise<void> {
  const actor = entry.actor ?? SYSTEM;
  await db()`
    insert into app.audit_log
      (at, actor_admin_id, actor_label, action, entity_type, entity_id, summary, ip_hash)
    values (
      ${at}::timestamptz,
      ${actor.kind === 'admin' ? actor.adminId : null},
      ${actor.label},
      ${entry.action},
      ${entry.entityType},
      ${entry.entityId ?? null},
      ${entry.summary ?? `${entry.action} happened.`},
      ${fakeIpHash(1)}
    )
  `;
}

beforeAll(async () => {
  await resetData();
});

beforeEach(async () => {
  await resetData();
  await resetBookingData();
  const ownerRow = await insertAdmin({ email: 'owner@example.com', displayName: 'Shell Owner' });
  const managerRow = await insertAdmin({
    email: 'manager@example.com',
    displayName: 'Shell Manager',
    role: 'manager',
  });
  owner = { kind: 'admin', adminId: ownerRow.id, label: 'Shell Owner' };
  manager = { kind: 'admin', adminId: managerRow.id, label: 'Shell Manager' };
});

afterAll(async () => {
  await resetData();
  await closeDb();
});

describe('listAuditLog', () => {
  async function seedHistory(): Promise<void> {
    // Times are UTC; the property is five and a half hours ahead.
    await auditAt('2026-11-10T06:00:00Z', {
      action: 'reservation.create',
      entityType: 'reservation',
      entityId: 'r-1',
      actor: owner,
    });
    await auditAt('2026-11-10T07:00:00Z', {
      action: 'reservation.status',
      entityType: 'reservation',
      entityId: 'r-1',
      actor: manager,
    });
    await auditAt('2026-11-11T05:00:00Z', {
      action: 'enquiry.create',
      entityType: 'enquiry',
      entityId: 'e-1',
      actor: VISITOR,
    });
    // 18:20 UTC on the 11th is 23:50 on the 11th at the property.
    await auditAt('2026-11-11T18:20:00Z', {
      action: 'auth.login',
      entityType: 'admin_user',
      entityId: owner.adminId,
      actor: owner,
    });
    // 19:00 UTC on the 11th is 00:30 on the 12th at the property.
    await auditAt('2026-11-11T19:00:00Z', {
      action: 'reservation.cancel',
      entityType: 'reservation',
      entityId: 'r-2',
      actor: owner,
    });
    await auditAt('2026-11-12T09:00:00Z', {
      action: 'auth.login_failed',
      entityType: 'admin_user',
      entityId: null,
    });
    await auditAt('2026-11-12T10:00:00Z', {
      action: 'block.create',
      entityType: 'block',
      entityId: 'b-1',
      actor: manager,
    });
  }

  it('lists everything, newest first, without the address hash', async () => {
    await seedHistory();
    const list = await listAuditLog();

    expect(list.total).toBe(7);
    expect(list.page).toBe(1);
    expect(list.pageSize).toBe(25);
    expect(list.pageCount).toBe(1);
    expect(list.items.map((entry) => entry.action)).toEqual([
      'block.create',
      'auth.login_failed',
      'reservation.cancel',
      'auth.login',
      'enquiry.create',
      'reservation.status',
      'reservation.create',
    ]);

    const first = list.items[0];
    expect(first).toEqual({
      id: expect.stringMatching(/^\d+$/),
      at: new Date('2026-11-12T10:00:00Z'),
      actorAdminId: manager.adminId,
      actorLabel: 'Shell Manager',
      action: 'block.create',
      entityType: 'block',
      entityId: 'b-1',
      summary: 'block.create happened.',
      before: null,
      after: null,
    });
    expect(JSON.stringify(list)).not.toContain(fakeIpHash(1));
  });

  it('orders entries that share a moment by their number, newest first', async () => {
    await auditAt('2026-11-12T10:00:00Z', {
      action: 'guest.create',
      entityType: 'guest',
      entityId: 'g-1',
    });
    await auditAt('2026-11-12T10:00:00Z', {
      action: 'guest.update',
      entityType: 'guest',
      entityId: 'g-1',
    });
    const list = await listAuditLog();
    expect(list.items.map((entry) => entry.action)).toEqual(['guest.update', 'guest.create']);
  });

  it('pages, and still knows the total on a page past the end', async () => {
    await seedHistory();
    const first = await listAuditLog({ page: 1, pageSize: 3 });
    const third = await listAuditLog({ page: 3, pageSize: 3 });
    const beyond = await listAuditLog({ page: 9, pageSize: 3 });

    expect(first.items).toHaveLength(3);
    expect(first.pageCount).toBe(3);
    expect(third.items.map((entry) => entry.action)).toEqual(['reservation.create']);
    expect(beyond.items).toEqual([]);
    expect(beyond.total).toBe(7);
    expect(beyond.pageCount).toBe(3);
    // No entry appears on two pages.
    const second = await listAuditLog({ page: 2, pageSize: 3 });
    const ids = [...first.items, ...second.items, ...third.items].map((entry) => entry.id);
    expect(new Set(ids).size).toBe(7);
  });

  it('applies limits to the page size and ignores a nonsense page', async () => {
    await seedHistory();
    expect((await listAuditLog({ pageSize: 100_000 })).pageSize).toBe(100);
    expect((await listAuditLog({ pageSize: 0 })).pageSize).toBe(25);
    expect((await listAuditLog({ page: -3 })).page).toBe(1);
    expect((await listAuditLog({ page: 1.5 })).page).toBe(1);
  });

  it('filters by the start of the action name', async () => {
    await seedHistory();
    expect((await listAuditLog({ actionPrefix: 'reservation.' })).total).toBe(3);
    expect(
      (await listAuditLog({ actionPrefix: 'auth.login' })).items.map((entry) => entry.action),
    ).toEqual(['auth.login_failed', 'auth.login']);
    expect((await listAuditLog({ actionPrefix: 'block.create' })).total).toBe(1);
    expect((await listAuditLog({ actionPrefix: 'nothing.' })).total).toBe(0);
  });

  it('treats the prefix as plain text: it cannot be used as a pattern', async () => {
    await seedHistory();
    // Not well formed: ignored, like an empty filter.
    expect((await listAuditLog({ actionPrefix: '%' })).total).toBe(7);
    expect((await listAuditLog({ actionPrefix: "x' or '1'='1" })).total).toBe(7);
    // Well formed but with an underscore, which LIKE would read as "any character".
    await auditAt('2026-11-12T11:00:00Z', { action: 'authxlogin', entityType: 'admin_user' });
    expect((await listAuditLog({ actionPrefix: 'auth_' })).total).toBe(0);
  });

  it('filters by kind of record, by one record, and by who did it', async () => {
    await seedHistory();
    expect((await listAuditLog({ entityType: 'reservation' })).total).toBe(3);
    expect((await listAuditLog({ entityType: 'reservation', entityId: 'r-1' })).total).toBe(2);
    expect((await listAuditLog({ entityType: 'RESERVATION; drop' })).total).toBe(7);

    expect((await listAuditLog({ actorAdminId: owner.adminId })).total).toBe(3);
    expect((await listAuditLog({ actorAdminId: manager.adminId.toUpperCase() })).total).toBe(2);
    expect(
      (await listAuditLog({ actorAdminId: owner.adminId, actionPrefix: 'reservation.' })).total,
    ).toBe(2);
    // An id that is not an id names nobody: nothing, not everything.
    expect((await listAuditLog({ actorAdminId: 'everyone' })).total).toBe(0);
  });

  it('filters by day at the property, both ends included', async () => {
    await seedHistory();
    // The 12th at the property begins at 18:30 UTC on the 11th.
    expect((await listAuditLog({ from: '2026-11-12' })).items.map((entry) => entry.action)).toEqual(
      ['block.create', 'auth.login_failed', 'reservation.cancel'],
    );
    expect((await listAuditLog({ to: '2026-11-11' })).items.map((entry) => entry.action)).toEqual([
      'auth.login',
      'enquiry.create',
      'reservation.status',
      'reservation.create',
    ]);
    expect((await listAuditLog({ from: '2026-11-11', to: '2026-11-11' })).total).toBe(2);
    expect((await listAuditLog({ from: '2026-11-13' })).total).toBe(0);
    // A date that is not a date is ignored.
    expect((await listAuditLog({ from: '2026-02-30', to: 'soon' })).total).toBe(7);
    // In another time zone the same moments fall on other days.
    expect((await listAuditLog({ from: '2026-11-12' }, { timeZone: 'UTC' })).total).toBe(2);
  });

  it('reads what the booking core and the sign-in services really write', async () => {
    const villas = await villaIds();
    const reservation = await createReservation(
      {
        guest: { fullName: 'Test Guest History', phone: '+91 00000 01234' },
        unitIds: [villas['villa-1'] ?? ''],
        checkIn: day(400),
        checkOut: day(402),
        adults: 2,
        channelCode: 'phone',
      },
      owner,
      fakeIpHash(2),
    );
    await recordAudit(db(), {
      actor: SYSTEM,
      action: 'property.update',
      entityType: 'property',
      summary: 'Changed the settings.',
      before: { minNights: 1 },
      after: { minNights: 2 },
    });

    const about = await listAuditLog({ entityType: 'reservation', entityId: reservation.id });
    expect(about.items.map((entry) => entry.action)).toEqual(['reservation.create']);
    expect(about.items[0]?.actorAdminId).toBe(owner.adminId);

    const settings = await listAuditLog({ actionPrefix: 'property.' });
    expect(settings.items[0]).toMatchObject({ before: { minNights: 1 }, after: { minNights: 2 } });
    expect((await listAuditLog({ actorAdminId: owner.adminId })).total).toBeGreaterThanOrEqual(2);
  });
});

describe('listRecordHistory', () => {
  it('gives the entries about one record, newest first, and nothing for a bad request', async () => {
    await auditAt('2026-11-10T06:00:00Z', {
      action: 'guest.create',
      entityType: 'guest',
      entityId: 'g-1',
    });
    await auditAt('2026-11-11T06:00:00Z', {
      action: 'guest.update',
      entityType: 'guest',
      entityId: 'g-1',
    });
    await auditAt('2026-11-11T07:00:00Z', {
      action: 'guest.update',
      entityType: 'guest',
      entityId: 'g-2',
    });

    const history = await listRecordHistory('guest', 'g-1');
    expect(history.map((entry) => entry.action)).toEqual(['guest.update', 'guest.create']);
    expect(Object.keys(history[0] ?? {}).sort()).toEqual([
      'action',
      'actorAdminId',
      'actorLabel',
      'after',
      'at',
      'before',
      'id',
      'summary',
    ]);
    expect(await listRecordHistory('guest', 'g-1', { limit: 1 })).toHaveLength(1);
    expect(await listRecordHistory('guest', 'nobody')).toEqual([]);
    expect(await listRecordHistory('Guest; drop', 'g-1')).toEqual([]);
    expect(await listRecordHistory('guest', '')).toEqual([]);
  });
});

describe('the Today screen', () => {
  async function enquire(name: string, phone: string) {
    return createEnquiry(
      {
        guest: { fullName: name, phone },
        checkIn: day(30),
        checkOut: day(32),
        adults: 2,
        consent: true,
      },
      VISITOR,
    );
  }

  it('starts as a first run and stops being one once anything is entered', async () => {
    expect(await recordsEverKept()).toEqual({ bookings: false, enquiries: false, blocks: false });
    expect((await getTodayView()).firstRun).toBe(true);

    const villas = await villaIds();
    await createBlock(
      {
        unitIds: [villas['villa-5'] ?? ''],
        startsOn: day(50),
        endsOn: day(52),
        reason: 'Painting',
      },
      owner,
    );
    expect(await recordsEverKept()).toEqual({ bookings: false, enquiries: false, blocks: true });
    expect((await getTodayView()).firstRun).toBe(false);
  });

  it('lists unanswered enquiries with the one that has waited longest first', async () => {
    const first = await enquire('Test Guest Early', '+91 00000 02001');
    const second = await enquire('Test Guest Middle', '+91 00000 02002');
    const third = await enquire('Test Guest Late', '+91 00000 02003');
    const answered = await enquire('Test Guest Answered', '+91 00000 02004');
    await db()`update app.enquiries set created_at = now() - interval '3 days' where id = ${first.id}`;
    await db()`update app.enquiries set created_at = now() - interval '5 hours' where id = ${second.id}`;
    await db()`update app.enquiries set created_at = now() - interval '10 minutes' where id = ${third.id}`;
    await db()`update app.enquiries set created_at = now() - interval '9 days' where id = ${answered.id}`;
    await setEnquiryStatus(answered.id, 'contacted', owner);

    const waiting = await listWaitingEnquiries();
    expect(waiting.map((enquiry) => enquiry.guestName)).toEqual([
      'Test Guest Early',
      'Test Guest Middle',
      'Test Guest Late',
    ]);
    expect(waiting[0]).toMatchObject({
      id: first.id,
      reference: first.reference,
      checkIn: day(30),
      checkOut: day(32),
      adults: 2,
      children: 0,
      unitsRequested: 1,
    });
    expect(waiting[0]?.receivedAt).toBeInstanceOf(Date);
    expect((await listWaitingEnquiries(2)).map((enquiry) => enquiry.guestName)).toEqual([
      'Test Guest Early',
      'Test Guest Middle',
    ]);
    // Limits are clamped rather than trusted.
    expect(await listWaitingEnquiries(0)).toHaveLength(1);
    expect(await listWaitingEnquiries(10_000)).toHaveLength(3);
  });

  it('puts the whole screen together from the demo data', async () => {
    await seedDemoData(db());
    const view = await getTodayView();

    expect(view.firstRun).toBe(false);
    expect(view.summary.today).toBe(day(0));
    expect(view.summary.occupancy).toHaveLength(14);
    expect(view.waiting).toHaveLength(view.summary.newEnquiries);
    expect(view.inHouse).toHaveLength(view.summary.inHouse.reservations);
    expect(view.inHouse.every((stay) => stay.status === 'checked_in')).toBe(true);
    expect(view.summary.arrivals.length).toBeGreaterThan(0);
    expect(view.summary.departures.length).toBeGreaterThan(0);
    expect(view.notices).toMatchObject({ failed: 0, notSetUp: 0, waiting: 0, latestFailed: [] });
    expect(typeof view.notices.emailConfigured).toBe('boolean');
    expect(view.readAt).toBeInstanceOf(Date);
  });

  it('counts the notices that were not sent', async () => {
    await db()`
      insert into app.notification_outbox (kind, recipient, subject, body_text, status, last_error)
      values
        ('enquiry_ack_guest', 'guest@example.com', 'We have your enquiry', 'Body', 'failed', 'Mailbox full'),
        ('enquiry_received_owner', null, 'New enquiry', 'Body', 'skipped_not_configured', 'No address'),
        ('enquiry_received_owner', null, 'New enquiry', 'Body', 'skipped_not_configured', 'No address'),
        ('reservation_confirmed_guest', 'guest@example.com', 'Confirmed', 'Body', 'sent', null)
    `;
    const { notices } = await getTodayView();
    expect(notices.failed).toBe(1);
    expect(notices.notSetUp).toBe(2);
    expect(notices.latestFailed.map((notice) => notice.kind)).toEqual(['enquiry_ack_guest']);
  });
});
