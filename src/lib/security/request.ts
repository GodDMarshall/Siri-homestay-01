import 'server-only';
import { headers } from 'next/headers';
import { clientIpHash } from './ip';

// The only part of src/lib/security that needs a live request. Everything it
// calls is a pure function in ./ip, which is where the tests are.

const MAX_USER_AGENT_LENGTH = 400;

export interface RequestContext {
  /** Salted hash of the caller's address; null when no address header was sent. */
  ipHash: string | null;
  /** The browser's own description of itself, shortened; null when absent. */
  userAgent: string | null;
}

/** Salted hash of the caller's address. Call it in a Server Action or Route Handler. */
export async function requestIpHash(): Promise<string | null> {
  return clientIpHash(await headers());
}

/** What server actions record about the caller: the address hash and the user agent. */
export async function requestContext(): Promise<RequestContext> {
  const requestHeaders = await headers();
  const userAgent = requestHeaders.get('user-agent')?.trim() || null;
  return {
    ipHash: clientIpHash(requestHeaders),
    userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
  };
}
