// The enquiry form, from the first tap to the confirmation page.
//
// Real submissions: this file sends TWO enquiries per run (one with JavaScript,
// one without), both in tests marked @desktop-only, so the phone project sends
// none. The form allows six enquiries an hour from one address, and every
// browser in a test run shares one address: keep it that way when adding tests.
// A form that fails validation is never counted, so the validation tests are free.
//
// The tests run against a server with the demo data. To check what a submission
// stored they read the database directly: the throw-away one that
// `npm run e2e:server` starts, or the one named by E2E_DATABASE_URL when the
// server was started by hand (E2E_BASE_URL). Without either, those checks are
// skipped and the rest still runs.
import { expect, test, type Page } from '@playwright/test';
import postgres from 'postgres';
import {
  expectAccessible,
  expectNoSidewaysScroll,
  waitForQuiet,
  watchPage,
} from './support/checks';

const DATABASE_URL =
  process.env.E2E_DATABASE_URL ??
  (process.env.E2E_BASE_URL
    ? undefined
    : `postgres://postgres:postgres@127.0.0.1:${process.env.E2E_DB_PORT ?? 54343}/siri_e2e`);

// A form sent within three seconds of the page being shown is handed back to be
// sent again. A test that sends for real waits past that first.
const PAST_THE_ROBOT_CHECK = 3500;

const REFERENCE = /^SH-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/;

/** A calendar date some days from now, as the date inputs take it. */
function dayFromNow(days: number): string {
  // en-CA prints a date as YYYY-MM-DD; the zone is the property's.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() + days * 86_400_000),
  );
}

interface StoredEnquiry {
  preferredRoom: string | null;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  unitsRequested: number;
  message: string | null;
  status: string;
  consentGiven: boolean;
  addressIsHashed: boolean;
  fullName: string;
  phone: string | null;
  email: string | null;
  notices: string[];
}

/** What the database holds for a reference; undefined when no database can be reached from here. */
async function storedEnquiry(reference: string): Promise<StoredEnquiry | null | undefined> {
  if (!DATABASE_URL) return undefined;
  const sql = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    const rows = await sql<StoredEnquiry[]>`
      select e.preferred_room as "preferredRoom",
             to_char(e.check_in, 'YYYY-MM-DD') as "checkIn",
             to_char(e.check_out, 'YYYY-MM-DD') as "checkOut",
             e.adults, e.children, e.units_requested as "unitsRequested", e.message,
             e.status::text as status,
             e.consent_at is not null as "consentGiven",
             coalesce(e.ip_hash ~ '^[0-9a-f]{64}$', true) as "addressIsHashed",
             g.full_name as "fullName", g.phone, g.email,
             array(
               select o.kind::text from app.notification_outbox o
                where o.related_id = e.id order by o.kind::text
             ) as notices
        from app.enquiries e
        join app.guests g on g.id = e.guest_id
       where e.reference = ${reference}
    `;
    return rows[0] ?? null;
  } finally {
    await sql.end();
  }
}

/** The form is interactive once its number steppers have shown their buttons. */
async function openForm(page: Page, path = '/enquire'): Promise<void> {
  await page.goto(path);
  await page.locator('.ui-stepper[data-ready]').first().waitFor();
}

const summary = (page: Page) => page.getByTestId('enquiry-summary');
const sendButton = (page: Page) => page.getByRole('button', { name: 'Send enquiry' });

test.describe('the enquiry page', () => {
  test('is complete, accessible and fits a small phone', async ({ page }) => {
    const watch = await watchPage(page);
    await openForm(page);
    await waitForQuiet(page);

    await expect(page).toHaveTitle(/^Enquire \| Siri Homestay$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Enquire about a stay');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/enquire$/);
    await expect(page.locator('script[type="application/ld+json"]')).not.toHaveCount(0);

    // An enquiry, not a booking: said before the form and again at the button.
    await expect(page.getByRole('main')).toContainText('This is an enquiry, not a booking');
    await expect(page.getByRole('main')).toContainText('No payment is taken on this website.');
    // The phone numbers are there as an alternative, as links a phone can dial.
    await expect(page.getByRole('main').locator('a[href^="tel:+91"]').first()).toBeVisible();
    // What the homestay confirms in its reply, from the content.
    await expect(page.getByRole('heading', { name: 'What we confirm in our reply' })).toBeVisible();

    // Nothing says dates are free or full: the owner has not switched the hint on.
    await expect(page.getByTestId('availability-hint')).toHaveCount(0);

    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await expectNoSidewaysScroll(page);
    await watch.expectClean();
  });

  test('labels every field and tells the browser what each one is', async ({ page }) => {
    await openForm(page);
    await expect(page.getByLabel('Your name')).toHaveAttribute('autocomplete', 'name');
    const phone = page.getByLabel('Phone number');
    await expect(phone).toHaveAttribute('type', 'tel');
    await expect(phone).toHaveAttribute('autocomplete', 'tel');
    const email = page.getByLabel(/Email address/);
    await expect(email).toHaveAttribute('type', 'email');
    await expect(email).toHaveAttribute('autocomplete', 'email');
    await expect(page.getByLabel('Check-in date')).toHaveAttribute('type', 'date');
    await expect(page.getByLabel('Check-in date')).toHaveAttribute('min', dayFromNow(0));
    await expect(page.getByLabel('Check-out date')).toHaveAttribute('min', dayFromNow(1));
    await expect(page.getByRole('spinbutton', { name: 'Adults' })).toHaveValue('2');
    await expect(page.getByRole('spinbutton', { name: 'Children' })).toHaveValue('0');
    await expect(page.getByRole('spinbutton', { name: 'Villas' })).toHaveValue('1');
    await expect(page.getByRole('spinbutton', { name: 'Villas' })).toHaveAttribute('max', '5');
    await expect(page.getByRole('checkbox', { name: /I agree/ })).not.toBeChecked();
    await expect(page.getByRole('link', { name: /privacy notice/ })).toHaveAttribute(
      'href',
      '/privacy',
    );
    // No placeholder stands in for a label.
    await expect(page.locator('form[aria-label="Enquiry"] [placeholder]')).toHaveCount(0);
  });

  test('works with a keyboard: the steppers and the consent box', async ({ page }) => {
    await openForm(page);
    await page.getByRole('button', { name: 'One more: adults' }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect(page.getByRole('spinbutton', { name: 'Adults' })).toHaveValue('4');
    await page.getByRole('button', { name: 'One more: villas' }).click();
    await expect(page.getByRole('spinbutton', { name: 'Villas' })).toHaveValue('2');
    await page.getByRole('checkbox', { name: /I agree/ }).focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('checkbox', { name: /I agree/ })).toBeChecked();
  });

  test('makes check-out follow check-in and spells out the nights', async ({ page }) => {
    await openForm(page);
    const checkIn = page.getByLabel('Check-in date');
    const checkOut = page.getByLabel('Check-out date');
    const note = page.getByTestId('stay-note');

    await checkIn.fill(dayFromNow(40));
    await expect(checkOut).toHaveAttribute('min', dayFromNow(41));
    // Nothing is chosen for the visitor: the day they leave is theirs to say.
    await expect(checkOut).toHaveValue('');

    await checkOut.fill(dayFromNow(43));
    await expect(note).toContainText('3 nights');

    // The first day moves past the last: the stay keeps its three nights.
    await checkIn.fill(dayFromNow(50));
    await expect(checkOut).toHaveValue(dayFromNow(53));
    await expect(note).toContainText('3 nights');

    // A last day before the first is pointed out at once, in words.
    await checkOut.fill(dayFromNow(49));
    await expect(note).toHaveText('Check-out must be after check-in.');
  });

  test('says nothing about availability while the owner has not switched the hint on', async ({
    page,
    request,
  }) => {
    await openForm(page);
    const asked = page.waitForResponse((response) => response.url().includes('/api/availability'));
    await page.getByLabel('Check-in date').fill(dayFromNow(40));
    await page.getByLabel('Check-out date').fill(dayFromNow(42));
    const response = await asked;
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ enabled: false });
    await expect(page.getByTestId('stay-note')).toHaveText(/^2 nights: /);
    await expect(page.getByTestId('availability-hint')).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(/villas? free/i);

    // The endpoint itself: off, whatever is asked, and never cached.
    const direct = await request.get(
      `/api/availability?checkIn=${dayFromNow(10)}&checkOut=${dayFromNow(12)}`,
    );
    expect(direct.status()).toBe(200);
    expect(await direct.json()).toEqual({ enabled: false });
    expect(direct.headers()['cache-control']).toContain('no-store');
    const nonsense = await request.get('/api/availability?checkIn=soon&checkOut=later');
    expect(nonsense.status()).toBe(400);
  });
});

test.describe('validation', () => {
  test('errors are announced, tied to their fields, and focus moves to the summary', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    await openForm(page);
    await page.getByLabel('Your name').fill('Test Guest Browser');
    await page.getByLabel('Phone number').fill('12');
    await page.getByLabel(/Email address/).fill('not-an-address');
    await page.getByLabel('Check-in date').fill(dayFromNow(-3));
    await page.getByLabel('Check-out date').fill(dayFromNow(-4));
    await page.getByLabel(/Anything we should know/).fill('Two cars. Is there parking?');
    await sendButton(page).click();

    // The summary is an alert, it has the focus, and it names every problem.
    await expect(summary(page)).toBeVisible();
    await expect(summary(page)).toBeFocused();
    await expect(summary(page)).toHaveAttribute('role', 'alert');
    await expect(summary(page)).toContainText('5 answers need your attention');
    await expect(summary(page)).toContainText('Your enquiry has not been sent yet.');
    await expect(page).toHaveURL(/\/enquire$/);

    // Each message sits under its field and is tied to it.
    const expected: Array<[label: string | RegExp, id: string, message: string | RegExp]> = [
      ['Phone number', 'enquiry-phone', /Enter a phone number with its STD or country code/],
      [/Email address/, 'enquiry-email', /Enter an email address like name@example.com/],
      [
        'Check-in date',
        'enquiry-check-in',
        'Check-in cannot be in the past. Choose today or a later date.',
      ],
      ['Check-out date', 'enquiry-check-out', 'Check-out must be after check-in.'],
    ];
    for (const [label, id, message] of expected) {
      const field = page.getByLabel(label);
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(field).toHaveAttribute('aria-describedby', new RegExp(`${id}-error`));
      await expect(page.locator(`#${id}-error`)).toHaveText(message);
    }
    const consent = page.getByRole('checkbox', { name: /I agree/ });
    await expect(consent).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#enquiry-consent-error')).toHaveText(
      'Tick the box to agree before you send your enquiry.',
    );
    await expect(page.getByLabel('Your name')).not.toHaveAttribute('aria-invalid', 'true');

    // Nothing the visitor typed is lost.
    await expect(page.getByLabel('Your name')).toHaveValue('Test Guest Browser');
    await expect(page.getByLabel('Phone number')).toHaveValue('12');
    await expect(page.getByLabel(/Email address/)).toHaveValue('not-an-address');
    await expect(page.getByLabel('Check-in date')).toHaveValue(dayFromNow(-3));
    await expect(page.getByLabel(/Anything we should know/)).toHaveValue(
      'Two cars. Is there parking?',
    );

    // A message leaves its field as soon as the visitor corrects that answer.
    await consent.check();
    await expect(page.locator('#enquiry-consent-error')).toHaveCount(0);
    await expect(consent).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#enquiry-phone-error')).toBeVisible();

    // A line of the summary takes the visitor to its field.
    await summary(page)
      .getByRole('link', { name: /Enter a phone number/ })
      .click();
    await expect(page.getByLabel('Phone number')).toBeFocused();

    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await expectNoSidewaysScroll(page);
    await watch.expectClean();
  });

  test('a second answer from the server moves focus to the summary again', async ({ page }) => {
    await openForm(page);
    await sendButton(page).click();
    await expect(summary(page)).toBeFocused();
    await expect(summary(page)).toContainText('5 answers need your attention');

    await page.getByLabel('Your name').fill('Test Guest Browser');
    await sendButton(page).click();
    await expect(summary(page)).toContainText('4 answers need your attention');
    await expect(summary(page)).toBeFocused();
    await expect(page.getByLabel('Your name')).toHaveValue('Test Guest Browser');
  });

  test('is complete with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openForm(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await sendButton(page).click();
    await expect(summary(page)).toBeFocused();
  });
});

test.describe('arriving from a room page', () => {
  test('shows the room, says it is not a promise of a villa, and carries it with the form', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    await openForm(page, '/enquire?room=garden-room');
    const note = page.getByRole('group', { name: 'The Garden Room' });
    await expect(note).toBeVisible();
    await expect(note).toContainText('The room you were looking at');
    await expect(note).toContainText(
      'The photographs show one of the rooms at the homestay, not a particular villa.',
    );
    await expect(note).toContainText('We assign the villa when we confirm your stay.');
    await expect(note.getByRole('img')).toBeVisible();
    await expect(note.getByRole('link', { name: 'Back to The Garden Room' })).toHaveAttribute(
      'href',
      '/stay/garden-room',
    );
    await expect(page.locator('input[name="room"]')).toHaveValue('garden-room');
    // The address of the page for search engines stays the plain one.
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/enquire$/);

    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
    await watch.expectClean();
  });

  test('keeps the room through a round of corrections', async ({ page }) => {
    await openForm(page, '/enquire?room=timber-room');
    await sendButton(page).click();
    await expect(summary(page)).toBeVisible();
    await expect(page.getByRole('group', { name: 'The Timber Room' })).toBeVisible();
    await expect(page.locator('input[name="room"]')).toHaveValue('timber-room');
  });

  test('ignores a room that does not exist', async ({ page }) => {
    await openForm(page, '/enquire?room=presidential-suite');
    await expect(page.getByText('The room you were looking at')).toHaveCount(0);
    await expect(page.locator('input[name="room"]')).toHaveValue('');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Enquire about a stay');
  });
});

test.describe('the confirmation page', () => {
  test('shows a well-formed reference, what happens next and the phone numbers', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    await page.goto('/enquire/sent?ref=SH-7K3Q9D');
    await waitForQuiet(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We have your enquiry');
    await expect(page.getByTestId('enquiry-reference')).toHaveText('SH-7K3Q9D');
    await expect(page.getByRole('heading', { name: 'What happens next' })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('An enquiry is not a booking');
    await expect(page.getByRole('main').locator('a[href^="tel:+91"]')).toHaveCount(2);
    // For one visitor at one moment: kept out of search results.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    // No promise of a time by which the reply comes.
    await expect(page.getByRole('main')).not.toContainText(/within \d+|\d+ hours?|same day/i);

    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await expectNoSidewaysScroll(page);
    await watch.expectClean();
  });

  test('tidies a reference typed in lower case', async ({ page }) => {
    await page.goto('/enquire/sent?ref=sh-7k3q9d');
    await expect(page.getByTestId('enquiry-reference')).toHaveText('SH-7K3Q9D');
  });

  for (const [what, query] of [
    ['no reference', ''],
    ['a reservation reference', '?ref=SR-4M8T2X'],
    ['markup in place of a reference', '?ref=%3Cscript%3Ealert(1)%3C%2Fscript%3E'],
    ['a reference with characters that are never used', '?ref=SH-000000'],
    ['a reference given twice', '?ref=SH-7K3Q9D&ref=SH-7K3Q9E'],
  ] as const) {
    test(`prints nothing from the address for ${what}`, async ({ page }) => {
      await page.goto(`/enquire/sent${query}`);
      await expect(page.getByTestId('enquiry-reference')).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'Thank you for your enquiry',
      );
      await expect(page.getByRole('main')).not.toContainText('alert(1)');
      // The way to the form is offered instead.
      await expect(
        page.locator('.site-page-hero__actions').getByRole('link', { name: 'Enquire' }),
      ).toHaveAttribute('href', '/enquire');
    });
  }
});

test.describe('sending an enquiry', () => {
  test('with JavaScript: reaches the confirmation page with a reference @desktop-only', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    await openForm(page, '/enquire?room=white-room');
    const checkIn = dayFromNow(45);
    const checkOut = dayFromNow(48);

    await page.getByLabel('Your name').fill('Test Guest Browser');
    await page.getByLabel('Phone number').fill('+91 00000 20001');
    await page.getByLabel(/Email address/).fill('test.guest.browser@example.com');
    await page.getByLabel('Check-in date').fill(checkIn);
    await page.getByLabel('Check-out date').fill(checkOut);
    await page.getByRole('button', { name: 'One more: adults' }).click();
    await page.getByRole('button', { name: 'One more: children' }).click();
    await page.getByRole('button', { name: 'One more: villas' }).click();
    await page
      .getByLabel(/Anything we should know/)
      .fill('Sent by the browser test, with JavaScript.');
    await page.getByRole('checkbox', { name: /I agree/ }).check();
    await page.waitForTimeout(PAST_THE_ROBOT_CHECK);
    await sendButton(page).click();

    await page.waitForURL(/\/enquire\/sent\?ref=SH-/);
    const reference = new URL(page.url()).searchParams.get('ref') ?? '';
    expect(reference).toMatch(REFERENCE);
    await expect(page.getByTestId('enquiry-reference')).toHaveText(reference);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We have your enquiry');
    // The confirmation page carries the reference and nothing the visitor typed.
    await expect(page.getByRole('main')).not.toContainText('Test Guest Browser');
    await expect(page.getByRole('main')).not.toContainText('00000 20001');
    await expect(page.getByRole('main')).not.toContainText('test.guest.browser@example.com');
    await watch.expectClean();

    const stored = await storedEnquiry(reference);
    test.skip(stored === undefined, 'No database to read from: set E2E_DATABASE_URL.');
    expect(stored).toEqual({
      preferredRoom: 'white-room',
      checkIn,
      checkOut,
      adults: 3,
      children: 1,
      unitsRequested: 2,
      message: 'Sent by the browser test, with JavaScript.',
      status: 'new',
      consentGiven: true,
      addressIsHashed: true,
      fullName: 'Test Guest Browser',
      phone: '+91 00000 20001',
      email: 'test.guest.browser@example.com',
      notices: ['enquiry_ack_guest', 'enquiry_received_owner'],
    });
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('the page is complete and readable', async ({ page }) => {
      await page.goto('/enquire');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Enquire about a stay');
      await expect(page.getByLabel('Your name')).toBeVisible();
      await expect(page.getByRole('spinbutton', { name: 'Adults' })).toHaveValue('2');
      await expect(page.getByLabel('Check-in date')).toHaveAttribute('min', dayFromNow(0));
      await expect(sendButton(page)).toBeEnabled();
      await expect(page.getByRole('heading', { name: 'What happens next' })).toBeVisible();
      await expect(page.getByRole('main').locator('a[href^="tel:+91"]').first()).toBeVisible();
    });

    test('the same form posts, shows its errors with the answers kept, and then goes through @desktop-only', async ({
      page,
    }) => {
      await page.goto('/enquire?room=garden-room');
      const checkIn = dayFromNow(60);
      const checkOut = dayFromNow(62);

      // First an incomplete form: the server renders the page again.
      await page.getByLabel('Your name').fill('Test Guest Plain');
      await page.getByLabel('Phone number').fill('+91 00000 20002');
      await page.getByLabel('Check-in date').fill(checkIn);
      await page.getByLabel('Check-out date').fill(checkIn);
      await page.getByRole('spinbutton', { name: 'Adults' }).fill('4');
      await page
        .getByLabel(/Anything we should know/)
        .fill('Sent by the browser test, as a plain form.');
      await sendButton(page).click();

      await expect(summary(page)).toBeVisible();
      await expect(summary(page)).toContainText('2 answers need your attention');
      await expect(summary(page)).toHaveAttribute('autofocus', '');
      await expect(page.locator('#enquiry-check-out-error')).toHaveText(
        'Check-out must be after check-in.',
      );
      await expect(page.locator('#enquiry-consent-error')).toHaveText(
        'Tick the box to agree before you send your enquiry.',
      );
      await expect(page.getByLabel('Check-out date')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByLabel('Your name')).toHaveValue('Test Guest Plain');
      await expect(page.getByLabel('Phone number')).toHaveValue('+91 00000 20002');
      await expect(page.getByLabel('Check-in date')).toHaveValue(checkIn);
      await expect(page.getByRole('spinbutton', { name: 'Adults' })).toHaveValue('4');
      await expect(page.getByLabel(/Anything we should know/)).toHaveValue(
        'Sent by the browser test, as a plain form.',
      );
      await expect(page.getByRole('group', { name: 'The Garden Room' })).toBeVisible();
      await expect(page.locator('input[name="room"]')).toHaveValue('garden-room');

      // Corrected, it goes through like any other form.
      await page.getByLabel('Check-out date').fill(checkOut);
      await page.getByRole('checkbox', { name: /I agree/ }).check();
      await page.waitForTimeout(PAST_THE_ROBOT_CHECK);
      await sendButton(page).click();

      await page.waitForURL(/\/enquire\/sent\?ref=SH-/);
      const reference = new URL(page.url()).searchParams.get('ref') ?? '';
      expect(reference).toMatch(REFERENCE);
      await expect(page.getByTestId('enquiry-reference')).toHaveText(reference);

      const stored = await storedEnquiry(reference);
      test.skip(stored === undefined, 'No database to read from: set E2E_DATABASE_URL.');
      expect(stored).toEqual({
        preferredRoom: 'garden-room',
        checkIn,
        checkOut,
        adults: 4,
        children: 0,
        unitsRequested: 1,
        message: 'Sent by the browser test, as a plain form.',
        status: 'new',
        consentGiven: true,
        addressIsHashed: true,
        fullName: 'Test Guest Plain',
        phone: '+91 00000 20002',
        email: null,
        // No email address was given, so only the owner is told.
        notices: ['enquiry_received_owner'],
      });
    });
  });
});
