import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { submitEnquiry } from '@/lib/enquiry/submit';
import { closeDb, factsFor, resetEnquiryData, rowCounts, submission } from './helpers';

// A failure while queueing the notices must never cost the enquiry. Here the
// queueing function is replaced by one that first writes a message and then
// fails with a real database error, in the middle of the enquiry's transaction:
// the worst case, because PostgreSQL then refuses every later statement of a
// transaction unless the failed part is rolled back on its own.
vi.mock('@/lib/notify/queue', () => ({
  queueEnquiryNotifications: async (sql: ReturnType<typeof db>, enquiry: { enquiryId: string }) => {
    await sql`
      insert into app.notification_outbox (kind, recipient, subject, body_text, related_type, related_id)
      values ('enquiry_received_owner', 'owner@example.com', 'Half written', 'Half written',
              'enquiry', ${enquiry.enquiryId})
    `;
    await sql`select 1 / 0`;
    return [];
  },
}));

beforeEach(resetEnquiryData);
afterAll(async () => {
  await resetEnquiryData();
  await closeDb();
});

describe('when the notices cannot be queued', () => {
  it('the enquiry is saved all the same, and the half-written notice is undone', async () => {
    const logged: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
      logged.push(parts.map(String).join(' '));
    });
    let outcome;
    try {
      outcome = await submitEnquiry(submission(), factsFor());
    } finally {
      spy.mockRestore();
    }

    expect(outcome).toMatchObject({ status: 'sent', noticesQueued: 0 });
    expect(await rowCounts()).toMatchObject({ enquiries: 1, guests: 1, audit: 2, outbox: 0 });

    const stored = await db()<{ reference: string; status: string }[]>`
      select reference, status::text as status from app.enquiries
    `;
    expect(stored).toEqual([
      { reference: outcome.status === 'sent' ? outcome.reference : '', status: 'new' },
    ]);

    // The operator is told which enquiry went without its notices; no guest details in the log.
    expect(logged.join('\n')).toContain(`the notices for ${stored[0]?.reference}`);
    expect(logged.join('\n')).not.toContain('Test Guest Enquiry');
  });
});
