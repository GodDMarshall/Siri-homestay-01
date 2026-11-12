'use server';

import { z } from 'zod';
import { adminAction, refused, saved } from '@/lib/admin/action';
import { MAX_PASSWORD_LENGTH } from '@/lib/auth/password';
import { startSession } from '@/lib/auth/session';
import { changeOwnPassword } from '@/lib/auth/users';

// Passwords are taken exactly as typed: never trimmed, never sent back.
function passwordField(missing: string) {
  return z.preprocess(
    (value) => (typeof value === 'string' ? value : ''),
    z
      .string()
      .min(1, missing)
      .max(MAX_PASSWORD_LENGTH, `Keep the password to ${MAX_PASSWORD_LENGTH} characters or fewer.`),
  );
}

const changePasswordSchema = z
  .object({
    currentPassword: passwordField('Enter your current password.'),
    newPassword: passwordField('Enter a new password.'),
    repeatPassword: passwordField('Type the new password a second time.'),
  })
  .superRefine((input, context) => {
    if (input.newPassword && input.repeatPassword && input.newPassword !== input.repeatPassword) {
      context.addIssue({
        code: 'custom',
        path: ['repeatPassword'],
        message: 'The two new passwords are not the same. Type the new password again.',
      });
    }
    if (input.newPassword && input.newPassword === input.currentPassword) {
      context.addIssue({
        code: 'custom',
        path: ['newPassword'],
        message: 'The new password is the same as the current one. Choose a different one.',
      });
    }
  });

/**
 * The signed-in person changes their own password. The current password is
 * checked first (and wrong tries are limited); on success every other session
 * of theirs ends and this one carries on with a fresh cookie.
 */
export const changePassword = adminAction(changePasswordSchema, async (input, { admin, audit }) => {
  const result = await changeOwnPassword(admin.id, input.currentPassword, input.newPassword, audit);
  if (!result.ok) {
    if (result.reason === 'wrong_password') {
      return refused('Your password was not changed.', {
        fieldErrors: { currentPassword: [result.message] },
        code: result.reason,
      });
    }
    if (result.reason === 'weak_password') {
      return refused('Your password was not changed.', {
        fieldErrors: { newPassword: [result.message] },
        code: result.reason,
      });
    }
    return refused(result.message, { code: result.reason });
  }
  // Changing the password ended every session, this one included: start it again.
  await startSession(result.admin);
  return saved(
    'Your password is changed. Any other phone or computer that was signed in has been signed out.',
  );
});
