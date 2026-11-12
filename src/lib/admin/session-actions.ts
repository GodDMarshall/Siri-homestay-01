'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { LOGIN_PATH } from '@/lib/auth/access';
import { getAdmin } from '@/lib/auth/guards';
import { recordSignOut } from '@/lib/auth/login';
import { endSession, startSession } from '@/lib/auth/session';
import { bumpSessionVersion } from '@/lib/auth/users';
import { requestIpHash } from '@/lib/security/request';
import { adminAction, refused, saved } from './action';

// Signing out. These are the frame's own actions: the buttons live in the rail,
// in the phone menu and on the account page.

/**
 * Signs this browser out. It must also work for someone whose session has
 * already ended elsewhere, so it does not insist on a signed-in user: it clears
 * the cookie either way.
 */
export async function signOut(): Promise<void> {
  const admin = await getAdmin();
  if (admin) await recordSignOut(admin, await requestIpHash());
  await endSession();
  redirect(`${LOGIN_PATH}?signed-out=here`);
}

const nothing = z.object({});

/**
 * Ends every session of the signed-in person on every phone and computer,
 * this one included, and returns to the sign-in page.
 */
export const signOutEverywhere = adminAction(
  nothing,
  async (_input, { admin, audit }) => {
    const result = await bumpSessionVersion(admin.id, audit);
    if (!result.ok) return refused(result.message);
    await endSession();
    redirect(`${LOGIN_PATH}?signed-out=everywhere`);
  },
  { confirm: true },
);

/** Ends every other session of the signed-in person and keeps this one. */
export const signOutOtherDevices = adminAction(
  nothing,
  async (_input, { admin, audit }) => {
    const result = await bumpSessionVersion(admin.id, audit);
    if (!result.ok) return refused(result.message);
    // The cookie in this browser carries the old version: issue a new one.
    await startSession(result.admin);
    return saved('Your other devices are signed out. You are still signed in here.');
  },
  { confirm: true },
);
