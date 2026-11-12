'use server';

import { redirect } from 'next/navigation';
import { safeNextPath } from '@/lib/auth/access';
import { authenticate } from '@/lib/auth/login';
import { startSession } from '@/lib/auth/session';
import { requestIpHash } from '@/lib/security/request';

export interface LoginState {
  /** What to show above the form. The same sentence whichever part was wrong. */
  message: string;
  /** The email as typed, so it does not have to be typed again. Never the password. */
  email: string;
}

/**
 * Signs someone in. `authenticate` throttles the attempt, compares the password
 * in constant time and writes the audit entry; this action only sets the cookie
 * and decides where to go.
 */
export async function signIn(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');

  const result = await authenticate(email, password, await requestIpHash());
  if (!result.ok) {
    // One message for an unknown email, a wrong password and a switched-off
    // user; another for "too many attempts". Shown as it is.
    return { message: result.message, email: email.slice(0, 254) };
  }

  await startSession(result.admin);
  // `next` comes from the address of the page, so anyone can write anything into it.
  redirect(safeNextPath(formData.get('next')));
}
