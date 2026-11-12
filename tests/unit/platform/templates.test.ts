import { describe, expect, it } from 'vitest';
import { site } from '@/content/site';
import {
  enquiryAckGuest,
  enquiryReceivedOwner,
  escapeHtml,
  htmlFromText,
  reservationCancelledGuest,
  reservationConfirmedGuest,
  type EnquiryOwnerMessage,
  type RenderedMessage,
  type ReservationConfirmedMessage,
} from '@/lib/notify/templates';

const PHONES = site.contact.phones.map((phone) => phone.display);

const enquiry: EnquiryOwnerMessage = {
  reference: 'SH-7K3Q9D',
  guestName: 'Asha Rao',
  checkIn: '2027-03-12',
  checkOut: '2027-03-14',
  adults: 2,
  children: 1,
  unitsRequested: 1,
  guestEmail: 'asha@example.com',
  guestPhone: '+91 90000 00000',
  preferredRoom: 'The Timber Room',
  message: 'We would like a quiet villa.\n\nIs an early breakfast possible?',
  dashboardUrl: 'https://sirihomestay.example/admin/enquiries/7d3b0c1e-1111-4222-8333-444455556666',
};

const reservation: ReservationConfirmedMessage = {
  reference: 'SR-4M8T2X',
  guestName: 'Asha Rao',
  checkIn: '2027-03-12',
  checkOut: '2027-03-14',
  adults: 2,
  children: 0,
  unitCount: 2,
};

/** Tags that the templates write themselves. Anything else in the HTML came from data. */
function withoutOwnMarkup(html: string): string {
  return html.replace(
    /<\/?(?:!doctype html|html|head|meta|title|body|div|p|br|table|tr|th|td|blockquote)(?:\s[^<>]*)?>/gi,
    '',
  );
}

const all = (): [string, RenderedMessage, string][] => [
  ['new enquiry to the owner', enquiryReceivedOwner(enquiry), 'SH-7K3Q9D'],
  ['acknowledgement to the guest', enquiryAckGuest(enquiry), 'SH-7K3Q9D'],
  ['reservation confirmed', reservationConfirmedGuest(reservation), 'SR-4M8T2X'],
  ['reservation cancelled', reservationCancelledGuest(reservation), 'SR-4M8T2X'],
];

describe('notification templates', () => {
  it.each(all())(
    '%s: has the reference, readable dates and the phone numbers',
    (_name, message, reference) => {
      for (const part of [message.text, message.html]) {
        expect(part).toContain(reference);
        expect(part).toContain('Friday, 12 March 2027');
        expect(part).toContain('Sunday, 14 March 2027');
        for (const phone of PHONES) expect(part).toContain(phone);
        expect(part).not.toContain('2027-03-12');
      }
      expect(message.subject).toContain(reference);
      expect(message.subject).not.toMatch(/[\r\n]/);
    },
  );

  it.each(all())('%s: keeps to the house style', (_name, message) => {
    for (const part of [message.subject, message.text]) {
      expect(part).not.toContain('!');
      expect(part).not.toMatch(/nestled|hidden gem|unforgettable|undefined|null|NaN|\[object/i);
    }
    // Plain-text lines stay short enough to read in any mail client.
    expect(message.text.endsWith('\n')).toBe(true);
    expect(message.text).not.toMatch(/\n{3,}/);
  });

  it.each(all())(
    '%s: the HTML is exactly what htmlFromText makes of the text',
    (_name, message) => {
      expect(message.html).toBe(htmlFromText(message.text, message.subject));
      expect(message.html.startsWith('<!doctype html>')).toBe(true);
      expect(message.html).toContain('<html lang="en-IN">');
    },
  );

  it('tells the owner everything the guest sent, and where to open it', () => {
    const { subject, text } = enquiryReceivedOwner(enquiry);
    expect(subject).toBe('New enquiry SH-7K3Q9D: 12 Mar 2027 to 14 Mar 2027, Asha Rao');
    expect(text).toContain('  Guest: Asha Rao\n');
    expect(text).toContain('  Phone: +91 90000 00000\n');
    expect(text).toContain('  Email: asha@example.com\n');
    expect(text).toContain('  Nights: 2\n');
    expect(text).toContain('  Guests: 2 adults, 1 child\n');
    expect(text).toContain('  Villas asked for: 1\n');
    expect(text).toContain('  Came from the page: The Timber Room\n');
    expect(text).toContain(
      '> We would like a quiet villa.\n>\n> Is an early breakfast possible?\n',
    );
    expect(text).toContain(enquiry.dashboardUrl);
    expect(text).toMatch(/No nights are held for an enquiry/);
  });

  it('leaves out what was not given', () => {
    const { text } = enquiryReceivedOwner({
      ...enquiry,
      guestEmail: null,
      preferredRoom: '  ',
      message: null,
      dashboardUrl: null,
    });
    expect(text).not.toContain('Email:');
    expect(text).not.toContain('Came from the page');
    expect(text).not.toContain('Their message');
    expect(text).not.toContain('dashboard:');
  });

  it('tells the guest an enquiry is not a booking, and promises no availability', () => {
    const { subject, text } = enquiryAckGuest(enquiry);
    expect(subject).toBe('We have your enquiry SH-7K3Q9D | Siri Homestay');
    expect(text.startsWith('Dear Asha Rao,\n\n')).toBe(true);
    expect(text).toMatch(/not a booking/);
    expect(text).toMatch(/confirm whether your dates are available/);
    expect(text).not.toMatch(/is available|are available for you|confirmed your/i);
    // The guest's own message and contact details are not echoed back.
    expect(text).not.toContain('quiet villa');
    expect(text).not.toContain('asha@example.com');
  });

  it('confirms a stay with only what the owner entered', () => {
    const bare = reservationConfirmedGuest(reservation).text;
    expect(bare).toMatch(/Your stay at Siri Homestay is confirmed/);
    expect(bare).toContain('  Villas: 2\n');
    expect(bare).toContain('  Guests: 2 adults\n');
    expect(bare).toContain(site.mapsSearchUrl);
    // Nothing about times or money unless it was passed in.
    expect(bare).not.toMatch(/Check-in|Check-out|Amount|Rs /);

    const full = reservationConfirmedGuest({
      ...reservation,
      checkInTime: '13:00:00',
      checkOutTime: '11:00',
      quotedTotal: { amountMinor: 1_200_000, currency: 'INR' },
      noteForGuest: 'The last stretch of road is unpaved.\nCall us from Joladal Circle.',
    }).text;
    expect(full).toContain('  Check-in from: 1:00 pm\n');
    expect(full).toContain('  Check-out by: 11:00 am\n');
    expect(full).toContain('  Amount quoted: Rs 12,000\n');
    expect(full).toContain(
      'A note from us:\n\n> The last stretch of road is unpaved.\n> Call us from Joladal Circle.\n',
    );
  });

  it('formats amounts in rupees with Indian grouping, and paise only when there are any', () => {
    const amount = (amountMinor: number, currency = 'INR') =>
      /Amount quoted: (.*)\n/.exec(
        reservationConfirmedGuest({ ...reservation, quotedTotal: { amountMinor, currency } }).text,
      )?.[1];
    expect(amount(600_000)).toBe('Rs 6,000');
    expect(amount(12_345_600)).toBe('Rs 1,23,456');
    expect(amount(250_050)).toBe('Rs 2,500.50');
    expect(amount(10_000, 'USD')).toBe('USD 100');
  });

  it('says a cancelled reservation holds nothing any more', () => {
    const { subject, text } = reservationCancelledGuest({
      ...reservation,
      noteForGuest: 'As agreed on the phone.',
    });
    expect(subject).toBe('Your reservation SR-4M8T2X has been cancelled | Siri Homestay');
    expect(text).toMatch(/has been cancelled, and nothing is held for you/);
    expect(text).toContain('> As agreed on the phone.');
  });

  it('counts nights and guests in words that agree', () => {
    const one = enquiryAckGuest({
      ...enquiry,
      checkOut: '2027-03-13',
      adults: 1,
      children: 0,
    }).text;
    expect(one).toContain('  Nights: 1\n');
    expect(one).toContain('  Guests: 1 adult\n');
    const many = enquiryAckGuest({
      ...enquiry,
      checkIn: '2027-12-30',
      checkOut: '2028-01-02',
      adults: 4,
      children: 3,
    }).text;
    expect(many).toContain('  Nights: 3\n');
    expect(many).toContain('  Guests: 4 adults, 3 children\n');
    expect(many).toContain('  Arriving: Thursday, 30 December 2027\n');
    expect(many).toContain('  Leaving: Sunday, 2 January 2028\n');
  });
});

describe('escaping', () => {
  const hostile = {
    guestName: '<script>alert("x")</script> & <b>Bob</b>',
    guestEmail: '"><img src=x onerror=alert(1)>@example.com',
    guestPhone: "+91' onmouseover='alert(1)",
    preferredRoom: '</td></tr></table><h1>Free stay</h1>',
    message:
      '<a href="https://evil.example">Click here</a>\n</blockquote><script>steal()</script>\n&amp; already escaped',
  };

  it('escapes the five characters that matter', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
    expect(escapeHtml('&amp;')).toBe('&amp;amp;');
    expect(escapeHtml('plain text 123')).toBe('plain text 123');
  });

  it.each([
    ['new enquiry to the owner', () => enquiryReceivedOwner({ ...enquiry, ...hostile })],
    ['acknowledgement to the guest', () => enquiryAckGuest({ ...enquiry, ...hostile })],
    [
      'reservation confirmed',
      () =>
        reservationConfirmedGuest({
          ...reservation,
          guestName: hostile.guestName,
          noteForGuest: hostile.message,
        }),
    ],
    [
      'reservation cancelled',
      () =>
        reservationCancelledGuest({
          ...reservation,
          guestName: hostile.guestName,
          noteForGuest: hostile.message,
        }),
    ],
  ])('%s: nothing from the data becomes markup', (_name, render) => {
    const { html, text } = render();
    // The values are all there, as text.
    expect(html).toContain(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;b&gt;Bob&lt;/b&gt;',
    );
    // Take away the tags the template writes; no angle bracket may be left.
    const rest = withoutOwnMarkup(html);
    expect(rest).not.toMatch(/[<>]/);
    expect(html).not.toMatch(/<script|<img|<a |<h1/i);
    // The plain text keeps the characters as typed.
    expect(text).toContain('<script>alert("x")</script> & <b>Bob</b>');
  });

  it('escapes every interpolated value of the owner message', () => {
    const { html } = enquiryReceivedOwner({ ...enquiry, ...hostile });
    expect(html).toContain('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;@example.com');
    expect(html).toContain('+91&#39; onmouseover=&#39;alert(1)');
    expect(html).toContain('&lt;/td&gt;&lt;/tr&gt;&lt;/table&gt;&lt;h1&gt;Free stay&lt;/h1&gt;');
    expect(html).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;Click here&lt;/a&gt;');
    expect(html).toContain('&lt;/blockquote&gt;&lt;script&gt;steal()&lt;/script&gt;');
    expect(html).toContain('&amp;amp; already escaped');
    // One table and one quotation, as the template wrote them: the data closed neither.
    expect(html.match(/<table/g)).toHaveLength(1);
    expect(html.match(/<\/table>/g)).toHaveLength(1);
    expect(html.match(/<blockquote/g)).toHaveLength(1);
    expect(html.match(/<\/blockquote>/g)).toHaveLength(1);
  });

  it('escapes the title and the subject cannot carry a line break', () => {
    const message = enquiryReceivedOwner({
      ...enquiry,
      guestName: 'Asha</title><script>x</script>\r\nBcc: someone@example.com',
    });
    expect(message.subject).not.toMatch(/[\r\n]/);
    expect(message.html).toContain(
      '<title>New enquiry SH-7K3Q9D: 12 Mar 2027 to 14 Mar 2027, Asha&lt;/title&gt;&lt;script&gt;x&lt;/script&gt; Bcc: someone@example.com</title>',
    );
  });

  it('does not let a value start a block of its own in the text', () => {
    const { text, html } = enquiryReceivedOwner({
      ...enquiry,
      guestName: 'Asha\n\n  Reference: SH-FORGED\n\n> forged quote',
      message: 'line one\n\n  Status: paid in full\n\nline three',
    });
    // The name was flattened to one line inside the details.
    expect(text).toContain('  Guest: Asha Reference: SH-FORGED > forged quote\n');
    // Every line of the message stays inside the quotation.
    expect(text).toContain('> line one\n>\n>   Status: paid in full\n>\n> line three\n');
    expect(html.match(/<table/g)).toHaveLength(1);
    expect(html.match(/<blockquote/g)).toHaveLength(1);
  });

  it('removes control characters and direction overrides but keeps Indian scripts whole', () => {
    const { text } = enquiryAckGuest({
      ...enquiry,
      guestName: 'ಆಶಾ\u200dರಾವ್\u202e\u0007 gnp.exe',
    });
    expect(text).toContain('Dear ಆಶಾ\u200dರಾವ್ gnp.exe,');
    expect(text).not.toMatch(/[\u202e\u0007]/);
  });
});

describe('htmlFromText', () => {
  it('renders paragraphs, details and quotations', () => {
    const html = htmlFromText(
      'Hello there,\nsecond line\n\n  Reference: SH-1\n  Guests: 2 adults\n\n> quoted\n>\n> more\n',
      'A title',
    );
    expect(html).toContain('<title>A title</title>');
    expect(html).toMatch(/<p style="[^"]*">Hello there,<br>second line<\/p>/);
    expect(html).toMatch(
      /<th scope="row" style="[^"]*">Reference<\/th><td style="[^"]*">SH-1<\/td>/,
    );
    expect(html).toMatch(
      /<th scope="row" style="[^"]*">Guests<\/th><td style="[^"]*">2 adults<\/td>/,
    );
    expect(html).toMatch(/<blockquote style="[^"]*">quoted<br><br>more<\/blockquote>/);
  });

  it('treats a mixed block as an ordinary paragraph', () => {
    const html = htmlFromText('  Indented: yes\nnot indented\n', 't');
    expect(html).not.toContain('<table');
    expect(html).toContain('  Indented: yes<br>not indented');
  });
});
