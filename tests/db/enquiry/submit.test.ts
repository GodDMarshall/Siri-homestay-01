import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { isReference, setUnitStatus } from '@/lib/booking';
import { db } from '@/lib/db';
import { MIN_FILL_SECONDS, TOKEN_MAX_AGE_SECONDS, issueFormToken } from '@/lib/enquiry/spam-guard';
import { PUBLIC_ACTOR, submitEnquiry } from '@/lib/enquiry/submit';
import {
  ENQUIRY_ADDRESS_BUCKET,
  ENQUIRY_ADDRESS_RULE,
  ENQUIRY_SITE_BUCKET,
  ENQUIRY_SITE_RULE,
} from '@/lib/enquiry/throttle';
import { UNKNOWN_ADDRESS_KEY } from '@/lib/security/ip';
import {
  NOTHING_STORED,
  VISITOR_ADDRESS,
  closeDb,
  day,
  factsFor,
  hitsIn,
  ipHashOf,
  resetEnquiryData,
  rowCounts,
  submission,
  withDatabaseDown,
} from './helpers';

beforeEach(resetEnquiryData);
afterAll(async () => {
  await resetEnquiryData();
  await closeDb();
});

interface StoredEnquiry {
  id: string;
  reference: string;
  preferredRoom: string | null;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  unitsRequested: number;
  message: string | null;
  status: string;
  channel: string;
  consentAt: Date;
  ipHash: string | null;
  userAgent: string | null;
  guestId: string;
  fullName: string;
  phone: string | null;
  phoneNormalised: string | null;
  email: string | null;
  emailNormalised: string | null;
}

async function storedEnquiries(): Promise<StoredEnquiry[]> {
  return db()<StoredEnquiry[]>`
    select e.id, e.reference, e.preferred_room as "preferredRoom",
           e.check_in as "checkIn", e.check_out as "checkOut", e.adults, e.children,
           e.units_requested as "unitsRequested", e.message, e.status::text as status,
           c.code as channel, e.consent_at as "consentAt", e.ip_hash as "ipHash",
           e.user_agent as "userAgent", g.id as "guestId", g.full_name as "fullName",
           g.phone, g.phone_normalised as "phoneNormalised", g.email,
           g.email_normalised as "emailNormalised"
      from app.enquiries e
      join app.guests g on g.id = e.guest_id
      join app.channels c on c.id = e.source_channel_id
     order by e.created_at, e.id
  `;
}

interface OutboxRow {
  kind: string;
  recipient: string | null;
  status: string;
  subject: string;
  bodyText: string;
  relatedType: string | null;
  relatedId: string | null;
}

async function outbox(): Promise<OutboxRow[]> {
  return db()<OutboxRow[]>`
    select kind::text as kind, recipient, status::text as status, subject,
           body_text as "bodyText", related_type as "relatedType", related_id as "relatedId"
      from app.notification_outbox
     order by created_at, kind
  `;
}

interface AuditRow {
  action: string;
  actorLabel: string;
  actorAdminId: string | null;
  entityType: string;
  entityId: string | null;
  ipHash: string | null;
}

async function audit(): Promise<AuditRow[]> {
  return db()<AuditRow[]>`
    select action, actor_label as "actorLabel", actor_admin_id as "actorAdminId",
           entity_type as "entityType", entity_id as "entityId", ip_hash as "ipHash"
      from app.audit_log
     order by id
  `;
}

async function setOwnerAddress(address: string | null): Promise<void> {
  await db()`update app.properties set notify_email = ${address} where slug = 'siri-homestay'`;
}

describe('an enquiry from a visitor', () => {
  it('is stored with its guest, the consent time and the hash of the address', async () => {
    const before = new Date();
    const outcome = await submitEnquiry(submission(), factsFor());
    const after = new Date();

    expect(outcome.status).toBe('sent');
    if (outcome.status !== 'sent') return;
    expect(isReference(outcome.reference, 'enquiry')).toBe(true);

    const rows = await storedEnquiries();
    expect(rows).toHaveLength(1);
    const stored = rows[0];
    expect(stored).toMatchObject({
      id: outcome.enquiryId,
      reference: outcome.reference,
      preferredRoom: 'timber-room',
      checkIn: day(30),
      checkOut: day(32),
      adults: 2,
      children: 1,
      unitsRequested: 1,
      message: 'Is breakfast included?',
      status: 'new',
      channel: 'direct_website',
      userAgent: 'Vitest (enquiry tests)',
      fullName: 'Test Guest Enquiry',
      phone: '+91 00000 14142',
      phoneNormalised: '+910000014142',
      email: 'test.guest.enquiry@example.com',
      emailNormalised: 'test.guest.enquiry@example.com',
    });

    // Consent is stamped by the database at the moment of saving.
    const consentAt = stored?.consentAt.getTime() ?? 0;
    expect(consentAt).toBeGreaterThanOrEqual(before.getTime() - 2000);
    expect(consentAt).toBeLessThanOrEqual(after.getTime() + 2000);

    // The address is stored as a salted digest and nowhere as itself.
    expect(stored?.ipHash).toBe(ipHashOf(VISITOR_ADDRESS));
    expect(stored?.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(VISITOR_ADDRESS);
  });

  it('writes the audit entries in the visitor’s name, with the same hash', async () => {
    const outcome = await submitEnquiry(submission(), factsFor());
    if (outcome.status !== 'sent') throw new Error(`Expected sent, got ${outcome.status}`);

    const entries = await audit();
    expect(entries.map((entry) => entry.action)).toEqual(['guest.create', 'enquiry.create']);
    for (const entry of entries) {
      expect(entry.actorLabel).toBe(PUBLIC_ACTOR.label);
      expect(entry.actorAdminId).toBeNull();
      expect(entry.ipHash).toBe(ipHashOf(VISITOR_ADDRESS));
    }
    expect(entries[1]).toMatchObject({ entityType: 'enquiry', entityId: outcome.enquiryId });
    const raw = await db()`select summary, before, after from app.audit_log`;
    expect(JSON.stringify(raw)).not.toContain(VISITOR_ADDRESS);
  });

  it('queues the notice to the owner and the acknowledgement to the guest', async () => {
    await setOwnerAddress('owner@example.com');
    const outcome = await submitEnquiry(submission(), factsFor());
    if (outcome.status !== 'sent') throw new Error(`Expected sent, got ${outcome.status}`);
    expect(outcome.noticesQueued).toBe(2);

    const messages = await outbox();
    expect(messages.map((message) => [message.kind, message.recipient, message.status])).toEqual([
      ['enquiry_ack_guest', 'test.guest.enquiry@example.com', 'pending'],
      ['enquiry_received_owner', 'owner@example.com', 'pending'],
    ]);
    for (const message of messages) {
      expect(message.relatedType).toBe('enquiry');
      expect(message.relatedId).toBe(outcome.enquiryId);
      expect(message.subject).toContain(outcome.reference);
      expect(message.bodyText).toContain(outcome.reference);
    }
    const forOwner = messages.find((message) => message.kind === 'enquiry_received_owner');
    // The owner reads the room in words, the guest's own message quoted, and how to reach them.
    expect(forOwner?.bodyText).toContain('Came from the page: The Timber Room');
    expect(forOwner?.bodyText).toContain('> Is breakfast included?');
    expect(forOwner?.bodyText).toContain('Phone: +91 00000 14142');
    const forGuest = messages.find((message) => message.kind === 'enquiry_ack_guest');
    expect(forGuest?.bodyText).toContain('This is an acknowledgement, not a booking.');
  });

  it('queues no acknowledgement when the guest gave no email address', async () => {
    await setOwnerAddress('owner@example.com');
    const outcome = await submitEnquiry(submission({ email: null }), factsFor());
    if (outcome.status !== 'sent') throw new Error(`Expected sent, got ${outcome.status}`);
    expect(outcome.noticesQueued).toBe(1);

    const messages = await outbox();
    expect(messages.map((message) => message.kind)).toEqual(['enquiry_received_owner']);
    const rows = await storedEnquiries();
    expect(rows[0]).toMatchObject({ email: null, emailNormalised: null });
  });

  it('records that a notice to the owner was due when no owner address is set', async () => {
    const outcome = await submitEnquiry(submission({ email: null }), factsFor());
    expect(outcome.status).toBe('sent');
    expect(await outbox()).toMatchObject([
      { kind: 'enquiry_received_owner', recipient: null, status: 'skipped_not_configured' },
    ]);
  });

  it('holds no nights', async () => {
    await submitEnquiry(submission({ villas: 5 }), factsFor());
    expect(await rowCounts()).toMatchObject({ enquiries: 1, allocations: 0 });
  });

  it('stores an enquiry without a room, a message or children', async () => {
    const outcome = await submitEnquiry(
      submission({ room: null, message: null, children: 0 }),
      factsFor(),
    );
    expect(outcome.status).toBe('sent');
    expect((await storedEnquiries())[0]).toMatchObject({
      preferredRoom: null,
      message: null,
      children: 0,
    });
  });

  it('files a second enquiry with the same details under the same guest', async () => {
    const first = await submitEnquiry(submission(), factsFor());
    const second = await submitEnquiry(
      submission({ checkIn: day(60), checkOut: day(63) }),
      factsFor(),
    );
    expect([first.status, second.status]).toEqual(['sent', 'sent']);
    const rows = await storedEnquiries();
    expect(rows).toHaveLength(2);
    expect(rows[0]?.guestId).toBe(rows[1]?.guestId);
    expect(rows[0]?.reference).not.toBe(rows[1]?.reference);
  });

  it('accepts a request whose address could not be read', async () => {
    const outcome = await submitEnquiry(submission(), { ipHash: null, userAgent: null });
    expect(outcome.status).toBe('sent');
    expect((await storedEnquiries())[0]).toMatchObject({ ipHash: null, userAgent: null });
  });
});

describe('the property’s own limits', () => {
  async function setLimits(limits: {
    minNights?: number;
    maxNights?: number;
    windowDays?: number;
    maxGuests?: number;
  }): Promise<void> {
    await db()`
      update app.properties
         set min_nights = ${limits.minNights ?? 1},
             max_nights = ${limits.maxNights ?? 30},
             booking_window_days = ${limits.windowDays ?? 365},
             max_guests_per_enquiry = ${limits.maxGuests ?? 40}
       where slug = 'siri-homestay'
    `;
  }

  it('refuse a stay the settings do not allow, with a message for each field', async () => {
    await setLimits({ minNights: 2, windowDays: 20, maxGuests: 4 });
    const outcome = await submitEnquiry(
      submission({ checkIn: day(30), checkOut: day(31), adults: 4, children: 1 }),
      factsFor(),
    );
    expect(outcome).toEqual({
      status: 'invalid',
      fieldErrors: {
        checkIn: expect.stringContaining('We take enquiries up to 20 days ahead.'),
        checkOut: 'The shortest stay is 2 nights. Choose a later check-out.',
        adults: 'One enquiry can cover up to 4 guests. For a larger group, please phone us.',
      },
      formErrors: [],
    });
    expect(await rowCounts()).toEqual(NOTHING_STORED);
  });

  it('refuse a check-in in the past', async () => {
    const outcome = await submitEnquiry(
      submission({ checkIn: day(-1), checkOut: day(2) }),
      factsFor(),
    );
    expect(outcome).toMatchObject({
      status: 'invalid',
      fieldErrors: { checkIn: 'Check-in cannot be in the past. Choose today or a later date.' },
    });
    expect(await rowCounts()).toEqual(NOTHING_STORED);
  });

  it('accept an arrival today and one on the last day of the booking window', async () => {
    const today = await submitEnquiry(
      submission({ checkIn: day(0), checkOut: day(1) }),
      factsFor(),
    );
    const last = await submitEnquiry(
      submission({ checkIn: day(365), checkOut: day(366) }),
      factsFor(),
    );
    const beyond = await submitEnquiry(
      submission({ checkIn: day(366), checkOut: day(367) }),
      factsFor(),
    );
    expect([today.status, last.status, beyond.status]).toEqual(['sent', 'sent', 'invalid']);
  });

  it('refuse a stay longer than the longest the form takes', async () => {
    const outcome = await submitEnquiry(
      submission({ checkIn: day(10), checkOut: day(41) }),
      factsFor(),
    );
    expect(outcome).toMatchObject({
      status: 'invalid',
      fieldErrors: { checkOut: expect.stringContaining('The longest stay') },
    });
  });

  it('refuse more villas than are in service, under the villas field', async () => {
    const villa = await db()<{ id: string }[]>`select id from app.units where code = 'villa-5'`;
    await setUnitStatus(
      villa[0]?.id ?? '',
      { status: 'out_of_service' },
      {
        kind: 'system',
        label: 'Enquiry tests',
      },
    );
    const outcome = await submitEnquiry(submission({ villas: 5 }), factsFor());
    expect(outcome).toMatchObject({
      status: 'invalid',
      fieldErrors: { villas: 'You can ask for up to 4 villas in one enquiry.' },
    });
    expect(await submitEnquiry(submission({ villas: 4 }), factsFor())).toMatchObject({
      status: 'sent',
    });
  });

  it('do not cost the visitor any of their allowance when they refuse a form', async () => {
    await setLimits({ minNights: 3 });
    for (let attempt = 0; attempt < ENQUIRY_ADDRESS_RULE.limit + 2; attempt += 1) {
      const outcome = await submitEnquiry(submission(), factsFor());
      expect(outcome.status).toBe('invalid');
    }
    expect(await hitsIn(ENQUIRY_ADDRESS_BUCKET)).toBe(0);
    expect(await hitsIn(ENQUIRY_SITE_BUCKET)).toBe(0);
    // Corrected, the same form goes through.
    const corrected = await submitEnquiry(submission({ checkOut: day(33) }), factsFor());
    expect(corrected.status).toBe('sent');
  });
});

describe('rate limits', () => {
  // A fixed moment in the middle of an hour: every hit of a test lands in one window.
  const NOW = new Date('2030-01-15T10:20:00.000Z');

  it('take six enquiries an hour from one address, then say when to try again', async () => {
    expect(ENQUIRY_ADDRESS_RULE).toEqual({ limit: 6, windowSeconds: 3600 });
    for (let sent = 0; sent < ENQUIRY_ADDRESS_RULE.limit; sent += 1) {
      const outcome = await submitEnquiry(submission({}, NOW), factsFor(), { now: NOW });
      expect(outcome.status).toBe('sent');
    }

    const refused = await submitEnquiry(submission({}, NOW), factsFor(), { now: NOW });
    expect(refused).toEqual({ status: 'limited', scope: 'address', retryAfterSeconds: 40 * 60 });
    // Six enquiries, each with its notice to the owner and its acknowledgement; none for the seventh.
    expect(await rowCounts()).toMatchObject({ enquiries: 6, guests: 1, outbox: 12 });
  });

  it('do not stop a visitor from another address', async () => {
    for (let sent = 0; sent < ENQUIRY_ADDRESS_RULE.limit; sent += 1) {
      await submitEnquiry(submission({}, NOW), factsFor(), { now: NOW });
    }
    const other = await submitEnquiry(submission({}, NOW), factsFor('203.0.113.99'), { now: NOW });
    expect(other.status).toBe('sent');
  });

  it('start again in the next hour', async () => {
    for (let sent = 0; sent < ENQUIRY_ADDRESS_RULE.limit; sent += 1) {
      await submitEnquiry(submission({}, NOW), factsFor(), { now: NOW });
    }
    const nextHour = new Date('2030-01-15T11:00:05.000Z');
    const outcome = await submitEnquiry(submission({}, nextHour), factsFor(), { now: nextHour });
    expect(outcome.status).toBe('sent');
  });

  it('give requests without an address one allowance between them', async () => {
    const nobody = { ipHash: null, userAgent: null };
    for (let sent = 0; sent < ENQUIRY_ADDRESS_RULE.limit; sent += 1) {
      expect((await submitEnquiry(submission({}, NOW), nobody, { now: NOW })).status).toBe('sent');
    }
    expect(await submitEnquiry(submission({}, NOW), nobody, { now: NOW })).toMatchObject({
      status: 'limited',
      scope: 'address',
    });
    const keys = await db()<{ key: string }[]>`
      select key_hash as key from app.rate_limit_hits where bucket = ${ENQUIRY_ADDRESS_BUCKET}
    `;
    expect(keys.map((row) => row.key)).toEqual([UNKNOWN_ADDRESS_KEY]);
  });

  it('never store the address, only its hash, in the counters', async () => {
    await submitEnquiry(submission({}, NOW), factsFor(), { now: NOW });
    const rows = await db()<{ bucket: string; key: string }[]>`
      select bucket, key_hash as key from app.rate_limit_hits order by bucket
    `;
    expect(rows).toEqual([
      { bucket: ENQUIRY_ADDRESS_BUCKET, key: ipHashOf(VISITOR_ADDRESS) },
      { bucket: ENQUIRY_SITE_BUCKET, key: 'all' },
    ]);
  });

  it('stop the whole site at sixty an hour, without charging the visitor who met the limit', async () => {
    expect(ENQUIRY_SITE_RULE).toEqual({ limit: 60, windowSeconds: 3600 });
    const windowStart = new Date('2030-01-15T10:00:00.000Z');
    await db()`
      insert into app.rate_limit_hits (bucket, key_hash, window_start, count)
      values (${ENQUIRY_SITE_BUCKET}, 'all', ${windowStart}, ${ENQUIRY_SITE_RULE.limit})
    `;

    const refused = await submitEnquiry(submission({}, NOW), factsFor(), { now: NOW });
    expect(refused).toEqual({ status: 'limited', scope: 'site', retryAfterSeconds: 40 * 60 });
    expect(await hitsIn(ENQUIRY_ADDRESS_BUCKET)).toBe(0);
    expect(await rowCounts()).toMatchObject({ enquiries: 0, guests: 0, outbox: 0, audit: 0 });
  });
});

describe('robots', () => {
  it('get the answer of a sent enquiry when they fill the hidden field, and nothing is stored', async () => {
    const outcome = await submitEnquiry(
      submission({ honeypot: 'https://example.com/buy-now' }),
      factsFor(),
    );
    expect(outcome.status).toBe('discarded');
    if (outcome.status !== 'discarded') return;
    // The decoy has the shape of a real reference, so the confirmation page looks the same.
    expect(isReference(outcome.reference, 'enquiry')).toBe(true);
    expect(await rowCounts()).toEqual(NOTHING_STORED);
  });

  it('are asked to send again when the form comes back faster than a person can fill it, and nothing is stored', async () => {
    const now = new Date();
    const outcome = await submitEnquiry(
      submission({
        formToken: issueFormToken({ now: new Date(now.getTime() - (MIN_FILL_SECONDS - 1) * 1000) }),
      }),
      factsFor(),
      { now },
    );
    expect(outcome.status).toBe('ask_again');
    expect(await rowCounts()).toEqual(NOTHING_STORED);
  });

  it('are not counted against the limits: a flood of them cannot lock real visitors out', async () => {
    for (let attempt = 0; attempt < ENQUIRY_ADDRESS_RULE.limit * 3; attempt += 1) {
      await submitEnquiry(submission({ honeypot: 'x' }), factsFor());
    }
    expect(await rowCounts()).toEqual(NOTHING_STORED);
    expect((await submitEnquiry(submission(), factsFor())).status).toBe('sent');
  });
});

describe('a page that went stale', () => {
  it('asks for the form again when the token has expired, and stores nothing', async () => {
    const now = new Date();
    const outcome = await submitEnquiry(
      submission({
        formToken: issueFormToken({
          now: new Date(now.getTime() - (TOKEN_MAX_AGE_SECONDS + 60) * 1000),
        }),
      }),
      factsFor(),
      { now },
    );
    expect(outcome).toEqual({ status: 'ask_again' });
    expect(await rowCounts()).toEqual(NOTHING_STORED);
  });

  it('asks again when the token is missing or was altered', async () => {
    for (const formToken of ['', 'v1.abc.def.ghi', `${submission().formToken}x`]) {
      expect(await submitEnquiry(submission({ formToken }), factsFor())).toEqual({
        status: 'ask_again',
      });
    }
    expect(await rowCounts()).toEqual(NOTHING_STORED);
  });
});

describe('when the database does not answer', () => {
  it('says the enquiry was not saved, and logs the fault without the visitor’s details', async () => {
    const { result, logged } = await withDatabaseDown(() =>
      submitEnquiry(submission(), factsFor()),
    );
    expect(result).toEqual({ status: 'unavailable' });

    expect(logged.length).toBeGreaterThan(0);
    const log = logged.join('\n');
    expect(log).toContain('Enquiry form:');
    for (const personal of ['Test Guest Enquiry', '00000 14142', 'example.com', VISITOR_ADDRESS]) {
      expect(log).not.toContain(personal);
    }

    // The real database, back in place, holds nothing of it.
    expect(await rowCounts()).toEqual(NOTHING_STORED);
  });

  it('takes the same enquiry once the database is back', async () => {
    const form = submission();
    await withDatabaseDown(() => submitEnquiry(form, factsFor()));
    expect((await submitEnquiry(form, factsFor())).status).toBe('sent');
  });
});
