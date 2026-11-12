import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { MAX_ATTEMPTS, dispatchPendingNotifications } from '@/lib/notify/dispatch';
import {
  NOT_CONFIGURED_REASON,
  type Mailer,
  type MailerState,
  type OutgoingEmail,
} from '@/lib/notify/email';
import {
  NO_RECIPIENT_NOTE,
  countNotifications,
  enqueueNotification,
  getNotification,
  isDeliverableAddress,
  listNotifications,
  ownerRecipient,
  requeueNotification,
  type NewNotification,
} from '@/lib/notify/outbox';
import {
  queueEnquiryNotifications,
  queueReservationCancelled,
  queueReservationConfirmed,
} from '@/lib/notify/queue';
import { htmlFromText } from '@/lib/notify/templates';
import { closeDb, resetData } from './helpers';

const ENQUIRY_ID = '7d3b0c1e-1111-4222-8333-444455556666';
const RESERVATION_ID = '9a8b7c6d-2222-4333-8444-555566667777';

function message(overrides: Partial<NewNotification> = {}): NewNotification {
  return {
    kind: 'enquiry_ack_guest',
    recipient: 'guest@example.com',
    subject: 'We have your enquiry SH-7K3Q9D | Siri Homestay',
    bodyText: 'Dear Asha,\n\nYour enquiry has reached us.\n',
    relatedType: 'enquiry',
    relatedId: ENQUIRY_ID,
    ...overrides,
  };
}

/** A mailer that records what it is given and fails when told to. */
function fakeMailer(failWith?: (email: OutgoingEmail) => unknown): {
  state: MailerState;
  sent: OutgoingEmail[];
  closed: () => number;
} {
  const sent: OutgoingEmail[] = [];
  let closes = 0;
  const mailer: Mailer = {
    from: 'Siri Homestay <bookings@example.com>',
    async send(email) {
      const failure = failWith?.(email);
      if (failure) throw failure;
      sent.push(email);
      return { messageId: `<${sent.length}@test.invalid>` };
    },
    close() {
      closes += 1;
    },
  };
  return { state: { configured: true, mailer }, sent, closed: () => closes };
}

/** Makes every pending message look as if its last attempt was long ago. */
async function letRetryWaitPass(): Promise<void> {
  // updated_at is stamped by a trigger on every UPDATE; for this one transaction
  // triggers are switched off so that the test can move it into the past.
  await db().begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`
      update app.notification_outbox
         set updated_at = now() - interval '1 day'
       where status = 'pending'
    `;
  });
}

beforeEach(resetData);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await db()`update app.properties set notify_email = null`;
  await resetData();
  await closeDb();
});

describe('enqueueNotification', () => {
  it('stores a pending message with nothing sent yet', async () => {
    const queued = await enqueueNotification(db(), message());
    expect(queued).toMatchObject({
      kind: 'enquiry_ack_guest',
      recipient: 'guest@example.com',
      subject: 'We have your enquiry SH-7K3Q9D | Siri Homestay',
      bodyText: 'Dear Asha,\n\nYour enquiry has reached us.\n',
      relatedType: 'enquiry',
      relatedId: ENQUIRY_ID,
      status: 'pending',
      attempts: 0,
      lastError: null,
      sentAt: null,
    });
    expect(await getNotification(queued.id)).toEqual(queued);
  });

  it("takes part in the caller's transaction: rolled back together, committed together", async () => {
    await expect(
      db().begin(async (tx) => {
        await enqueueNotification(tx, message());
        throw new Error('the enquiry could not be saved');
      }),
    ).rejects.toThrow('the enquiry could not be saved');
    expect(await listNotifications()).toEqual([]);

    await db().begin(async (tx) => {
      await enqueueNotification(tx, message());
    });
    expect(await listNotifications()).toHaveLength(1);
  });

  it('records a message with nobody to send it to as not sent', async () => {
    const queued = await enqueueNotification(
      db(),
      message({ kind: 'enquiry_received_owner', recipient: null }),
    );
    expect(queued).toMatchObject({
      recipient: null,
      status: 'skipped_not_configured',
      lastError: NO_RECIPIENT_NOTE,
    });
    expect(await enqueueNotification(db(), message({ recipient: '   ' }))).toMatchObject({
      recipient: null,
      status: 'skipped_not_configured',
    });
  });

  it('refuses addresses that could add a header or a second recipient', async () => {
    for (const recipient of [
      'guest@example.com\r\nBcc: other@example.com',
      'a@example.com, b@example.com',
      'Guest <guest@example.com>',
      'guest@example',
      'not-an-address',
    ]) {
      await expect(enqueueNotification(db(), message({ recipient }))).rejects.toThrow(
        /one plain email address/,
      );
      expect(isDeliverableAddress(recipient)).toBe(false);
    }
    expect(isDeliverableAddress('first.last+tag@mail.example.co.in')).toBe(true);
    expect(await listNotifications()).toEqual([]);
  });

  it('keeps the subject on one line and refuses an empty message', async () => {
    const queued = await enqueueNotification(
      db(),
      message({ subject: '  New enquiry\r\nBcc: someone@example.com  ' }),
    );
    expect(queued.subject).toBe('New enquiry Bcc: someone@example.com');
    await expect(enqueueNotification(db(), message({ subject: '   ' }))).rejects.toThrow(
      /subject and a body/,
    );
    await expect(enqueueNotification(db(), message({ bodyText: '\n' }))).rejects.toThrow(
      /subject and a body/,
    );
    await expect(enqueueNotification(db(), message({ relatedId: 'SH-7K3Q9D' }))).rejects.toThrow(
      /by id/,
    );
  });
});

describe('listing', () => {
  it('lists newest first and filters by status and by record', async () => {
    const first = await enqueueNotification(db(), message());
    const second = await enqueueNotification(
      db(),
      message({
        kind: 'reservation_confirmed_guest',
        relatedType: 'reservation',
        relatedId: RESERVATION_ID,
      }),
    );
    const third = await enqueueNotification(
      db(),
      message({ kind: 'enquiry_received_owner', recipient: null }),
    );
    await db()`update app.notification_outbox set created_at = now() - interval '2 hours' where id = ${first.id}`;
    await db()`update app.notification_outbox set created_at = now() - interval '1 hour' where id = ${second.id}`;

    expect((await listNotifications()).map((item) => item.id)).toEqual([
      third.id,
      second.id,
      first.id,
    ]);
    expect((await listNotifications({ status: 'pending' })).map((item) => item.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(
      (await listNotifications({ relatedType: 'reservation', relatedId: RESERVATION_ID })).map(
        (item) => item.id,
      ),
    ).toEqual([second.id]);
    expect((await listNotifications({ limit: 1 })).map((item) => item.id)).toEqual([third.id]);
    expect(
      (await listNotifications({ before: new Date(Date.now() - 90 * 60_000) })).map(
        (item) => item.id,
      ),
    ).toEqual([first.id]);
    expect(await listNotifications({ relatedId: 'not-an-id' })).toEqual([]);
    expect(await countNotifications()).toEqual({
      pending: 2,
      sent: 0,
      failed: 0,
      skipped_not_configured: 1,
    });
    expect(await getNotification('not-an-id')).toBeNull();
  });
});

describe('dispatch when email is not configured', () => {
  it('marks pending messages skipped_not_configured and never throws', async () => {
    vi.stubEnv('SMTP_HOST', '');
    vi.stubEnv('MAIL_FROM', '');
    const one = await enqueueNotification(db(), message());
    const two = await enqueueNotification(
      db(),
      message({ kind: 'enquiry_received_owner', recipient: 'owner@example.com' }),
    );

    const summary = await dispatchPendingNotifications();

    expect(summary).toEqual({
      configured: false,
      sent: 0,
      retryLater: 0,
      failed: 0,
      skipped: 2,
      error: null,
    });
    for (const id of [one.id, two.id]) {
      expect(await getNotification(id)).toMatchObject({
        status: 'skipped_not_configured',
        attempts: 0,
        sentAt: null,
      });
    }
    // Running it again finds nothing to do.
    expect(await dispatchPendingNotifications()).toMatchObject({ skipped: 0, error: null });
  });

  it('accepts the explicit not-configured state too, and leaves finished messages alone', async () => {
    const sent = await enqueueNotification(db(), message());
    await db()`update app.notification_outbox set status = 'sent', sent_at = now() where id = ${sent.id}`;
    const pending = await enqueueNotification(db(), message());

    const summary = await dispatchPendingNotifications({
      mailer: { configured: false, reason: NOT_CONFIGURED_REASON },
    });
    expect(summary).toMatchObject({ configured: false, skipped: 1 });
    expect(await getNotification(sent.id)).toMatchObject({ status: 'sent' });
    expect(await getNotification(pending.id)).toMatchObject({ status: 'skipped_not_configured' });
  });

  it('a skipped message can be queued again once email is set up', async () => {
    const queued = await enqueueNotification(db(), message());
    await dispatchPendingNotifications({
      mailer: { configured: false, reason: NOT_CONFIGURED_REASON },
    });
    expect(await requeueNotification(queued.id)).toBe(true);

    const { state, sent } = fakeMailer();
    expect(await dispatchPendingNotifications({ mailer: state })).toMatchObject({ sent: 1 });
    expect(sent).toHaveLength(1);
    // Already sent, no address, or unknown: nothing to queue again.
    expect(await requeueNotification(queued.id)).toBe(false);
    const noAddress = await enqueueNotification(db(), message({ recipient: null }));
    expect(await requeueNotification(noAddress.id)).toBe(false);
    expect(await requeueNotification('not-an-id')).toBe(false);
  });
});

describe('dispatch when email is configured', () => {
  it('sends pending messages oldest first, with the HTML made from the stored text', async () => {
    const older = await enqueueNotification(db(), message({ subject: 'First' }));
    const newer = await enqueueNotification(
      db(),
      message({ subject: 'Second', recipient: 'owner@example.com' }),
    );
    await db()`update app.notification_outbox set created_at = now() - interval '1 minute' where id = ${older.id}`;
    const { state, sent, closed } = fakeMailer();

    const summary = await dispatchPendingNotifications({ mailer: state });

    expect(summary).toEqual({
      configured: true,
      sent: 2,
      retryLater: 0,
      failed: 0,
      skipped: 0,
      error: null,
    });
    expect(sent.map((email) => email.subject)).toEqual(['First', 'Second']);
    expect(sent[0]).toEqual({
      to: 'guest@example.com',
      subject: 'First',
      text: 'Dear Asha,\n\nYour enquiry has reached us.\n',
      html: htmlFromText('Dear Asha,\n\nYour enquiry has reached us.\n', 'First'),
    });
    expect(closed()).toBe(1);
    for (const id of [older.id, newer.id]) {
      const stored = await getNotification(id);
      expect(stored).toMatchObject({ status: 'sent', attempts: 1, lastError: null });
      expect(stored?.sentAt).toBeInstanceOf(Date);
    }
    // Nothing is sent twice.
    expect(await dispatchPendingNotifications({ mailer: state })).toMatchObject({ sent: 0 });
    expect(sent).toHaveLength(2);
  });

  it('records an SMTP error, keeps the message for another try, and does not retry at once', async () => {
    const queued = await enqueueNotification(db(), message());
    const failing = fakeMailer(() => new Error('connect ECONNREFUSED 127.0.0.1:587'));

    expect(await dispatchPendingNotifications({ mailer: failing.state })).toMatchObject({
      sent: 0,
      retryLater: 1,
      failed: 0,
      error: null,
    });
    expect(await getNotification(queued.id)).toMatchObject({
      status: 'pending',
      attempts: 1,
      lastError: 'connect ECONNREFUSED 127.0.0.1:587',
      sentAt: null,
    });

    // Straight afterwards the message is not due yet.
    const working = fakeMailer();
    expect(await dispatchPendingNotifications({ mailer: working.state })).toMatchObject({
      sent: 0,
      retryLater: 0,
    });
    expect(working.sent).toHaveLength(0);

    await letRetryWaitPass();
    expect(await dispatchPendingNotifications({ mailer: working.state })).toMatchObject({
      sent: 1,
    });
    expect(await getNotification(queued.id)).toMatchObject({
      status: 'sent',
      attempts: 2,
      lastError: null,
    });
  });

  it(`gives up after ${MAX_ATTEMPTS} attempts`, async () => {
    const queued = await enqueueNotification(db(), message());
    const failing = fakeMailer(() => new Error('Greeting never received'));

    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt += 1) {
      expect(await dispatchPendingNotifications({ mailer: failing.state })).toMatchObject({
        retryLater: 1,
        failed: 0,
      });
      expect(await getNotification(queued.id)).toMatchObject({
        status: 'pending',
        attempts: attempt,
      });
      await letRetryWaitPass();
    }
    expect(await dispatchPendingNotifications({ mailer: failing.state })).toMatchObject({
      retryLater: 0,
      failed: 1,
    });
    expect(await getNotification(queued.id)).toMatchObject({
      status: 'failed',
      attempts: MAX_ATTEMPTS,
      lastError: 'Greeting never received',
    });

    // A failed message is left alone until someone queues it again.
    await letRetryWaitPass();
    const working = fakeMailer();
    expect(await dispatchPendingNotifications({ mailer: working.state })).toMatchObject({
      sent: 0,
    });
    expect(await requeueNotification(queued.id)).toBe(true);
    expect(await dispatchPendingNotifications({ mailer: working.state })).toMatchObject({
      sent: 1,
    });
  });

  it('gives up at once when the mail server refuses the recipient', async () => {
    const refused = await enqueueNotification(db(), message({ recipient: 'gone@example.com' }));
    const fine = await enqueueNotification(db(), message({ recipient: 'fine@example.com' }));
    const { state, sent } = fakeMailer((email) =>
      email.to === 'gone@example.com'
        ? Object.assign(
            new Error("Can't send mail - all recipients were rejected: 550 5.1.1 no such mailbox"),
            { code: 'EENVELOPE', responseCode: 550 },
          )
        : null,
    );

    expect(await dispatchPendingNotifications({ mailer: state })).toMatchObject({
      sent: 1,
      failed: 1,
      retryLater: 0,
    });
    expect(await getNotification(refused.id)).toMatchObject({ status: 'failed', attempts: 1 });
    expect((await getNotification(refused.id))?.lastError).toContain('550 5.1.1');
    expect(await getNotification(fine.id)).toMatchObject({ status: 'sent' });
    expect(sent.map((email) => email.to)).toEqual(['fine@example.com']);
  });

  it('does not send a message that has waited for days', async () => {
    const stale = await enqueueNotification(db(), message());
    await db()`update app.notification_outbox set created_at = now() - interval '4 days' where id = ${stale.id}`;
    const { state, sent } = fakeMailer();

    expect(await dispatchPendingNotifications({ mailer: state })).toMatchObject({
      sent: 0,
      failed: 1,
    });
    expect(sent).toHaveLength(0);
    expect(await getNotification(stale.id)).toMatchObject({
      status: 'failed',
      lastError: 'Not sent within 72 hours of being queued.',
    });
  });

  it('sends each message once when two runs start together', async () => {
    for (let index = 0; index < 12; index += 1)
      await enqueueNotification(db(), message({ subject: `Message ${index}` }));
    const { state, sent } = fakeMailer();

    const [first, second] = await Promise.all([
      dispatchPendingNotifications({ mailer: state }),
      dispatchPendingNotifications({ mailer: state }),
    ]);

    expect(first.sent + second.sent).toBe(12);
    expect(new Set(sent.map((email) => email.subject)).size).toBe(12);
    expect(await countNotifications()).toMatchObject({ sent: 12, pending: 0 });
  });

  it('respects the batch limit', async () => {
    for (let index = 0; index < 5; index += 1) await enqueueNotification(db(), message());
    const { state } = fakeMailer();
    expect(await dispatchPendingNotifications({ mailer: state, limit: 2 })).toMatchObject({
      sent: 2,
    });
    expect(await countNotifications()).toMatchObject({ sent: 2, pending: 3 });
  });

  it('never throws, even when the database cannot be reached', async () => {
    const holder = globalThis as unknown as { __siriSql?: unknown };
    const real = holder.__siriSql;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    holder.__siriSql = () => {
      throw new Error('the database is away');
    };
    try {
      const summary = await dispatchPendingNotifications({
        mailer: { configured: false, reason: NOT_CONFIGURED_REASON },
      });
      expect(summary).toMatchObject({ sent: 0, skipped: 0, error: 'the database is away' });
      expect(logged).toHaveBeenCalledOnce();
    } finally {
      holder.__siriSql = real;
    }
  });
});

describe('queueing from an event', () => {
  const enquiry = {
    enquiryId: ENQUIRY_ID,
    reference: 'SH-7K3Q9D',
    guestName: 'Asha Rao',
    guestEmail: 'asha@example.com',
    guestPhone: '+91 90000 00000',
    checkIn: '2027-03-12',
    checkOut: '2027-03-14',
    adults: 2,
    children: 0,
    unitsRequested: 1,
    preferredRoom: null,
    message: 'Is an early breakfast possible?',
  };

  it('a new enquiry queues a notice to the owner and an acknowledgement to the guest', async () => {
    vi.stubEnv('OWNER_NOTIFY_EMAIL', 'owner@example.com');
    const queued = await db().begin((tx) => queueEnquiryNotifications(tx, enquiry));

    expect(queued.map((item) => [item.kind, item.recipient, item.status])).toEqual([
      ['enquiry_received_owner', 'owner@example.com', 'pending'],
      ['enquiry_ack_guest', 'asha@example.com', 'pending'],
    ]);
    const [forOwner, forGuest] = queued;
    expect(forOwner?.subject).toBe('New enquiry SH-7K3Q9D: 12 Mar 2027 to 14 Mar 2027, Asha Rao');
    expect(forOwner?.bodyText).toContain(`http://localhost:3000/admin/enquiries/${ENQUIRY_ID}`);
    expect(forOwner?.bodyText).toContain('> Is an early breakfast possible?');
    expect(forGuest?.bodyText).toMatch(/not a booking/);
    expect(
      queued.every((item) => item.relatedType === 'enquiry' && item.relatedId === ENQUIRY_ID),
    ).toBe(true);
  });

  it('prefers the owner address set in the dashboard, and says so when there is none', async () => {
    vi.stubEnv('OWNER_NOTIFY_EMAIL', '');
    expect(await ownerRecipient()).toBeNull();
    const [withoutOwner] = await queueEnquiryNotifications(db(), { ...enquiry, guestEmail: null });
    expect(withoutOwner).toMatchObject({
      kind: 'enquiry_received_owner',
      recipient: null,
      status: 'skipped_not_configured',
      lastError: NO_RECIPIENT_NOTE,
    });
    // No email from the guest: no acknowledgement is queued.
    expect(await listNotifications()).toHaveLength(1);

    vi.stubEnv('OWNER_NOTIFY_EMAIL', 'from-env@example.com');
    expect(await ownerRecipient()).toBe('from-env@example.com');
    await db()`update app.properties set notify_email = 'from-dashboard@example.com'`;
    expect(await ownerRecipient()).toBe('from-dashboard@example.com');
    await db()`update app.properties set notify_email = null`;
  });

  it('reservation messages go to the guest when there is an address', async () => {
    const stay = {
      reservationId: RESERVATION_ID,
      reference: 'SR-4M8T2X',
      guestName: 'Asha Rao',
      checkIn: '2027-03-12',
      checkOut: '2027-03-14',
      adults: 2,
      children: 0,
    };

    const confirmed = await queueReservationConfirmed(db(), {
      ...stay,
      guestEmail: 'asha@example.com',
      unitCount: 1,
    });
    expect(confirmed).toMatchObject({
      kind: 'reservation_confirmed_guest',
      recipient: 'asha@example.com',
      status: 'pending',
      relatedType: 'reservation',
      relatedId: RESERVATION_ID,
    });
    expect(confirmed?.bodyText).toMatch(/is confirmed/);

    const cancelled = await queueReservationCancelled(db(), {
      ...stay,
      guestEmail: 'asha@example.com',
    });
    expect(cancelled).toMatchObject({ kind: 'reservation_cancelled_guest', status: 'pending' });
    expect(cancelled?.bodyText).toMatch(/has been cancelled/);

    expect(
      await queueReservationConfirmed(db(), { ...stay, guestEmail: null, unitCount: 1 }),
    ).toBeNull();
    expect(await queueReservationCancelled(db(), { ...stay, guestEmail: '  ' })).toBeNull();
    expect(await listNotifications()).toHaveLength(2);
  });
});
