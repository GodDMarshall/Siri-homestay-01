import type { NextRequest } from 'next/server';
import { availabilityHint } from '@/lib/enquiry/availability-hint';
import { requestIpHash } from '@/lib/security/request';

// The enquiry form's optional availability hint.
//
//   GET /api/availability?checkIn=2027-02-14&checkOut=2027-02-16
//
// While the owner has not switched the hint on (the default) the answer is
// { "enabled": false } and nothing about bookings is read. When it is on, the
// answer is { "enabled": true, "freeVillas": 3 }: one number and nothing else.

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0' };

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const hint = await availabilityHint(
    { checkIn: searchParams.get('checkIn'), checkOut: searchParams.get('checkOut') },
    { ipHash: await requestIpHash() },
  );

  switch (hint.status) {
    case 'off':
      return Response.json({ enabled: false }, { headers: NO_STORE });
    case 'ok':
      return Response.json({ enabled: true, freeVillas: hint.freeVillas }, { headers: NO_STORE });
    case 'invalid':
      return Response.json({ error: 'invalid_dates' }, { status: 400, headers: NO_STORE });
    case 'limited':
      return Response.json(
        { error: 'too_many_requests' },
        { status: 429, headers: { ...NO_STORE, 'Retry-After': String(hint.retryAfterSeconds) } },
      );
    case 'unavailable':
      return Response.json({ error: 'unavailable' }, { status: 503, headers: NO_STORE });
  }
}
