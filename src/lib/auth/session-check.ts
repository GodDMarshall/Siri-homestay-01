import 'server-only';
import { verifySessionToken, type TokenOptions } from './token';
import { findAdminById, type AdminUser } from './users';

// The check behind getAdmin() and requireAdmin(), without the cookie: it takes
// the token as an argument so that it can be tested against a real database.

/**
 * The signed-in user for a session token, or null when the token is missing or
 * invalid, the user no longer exists or is deactivated, or the user's
 * session_version has moved on since the token was signed (they signed out
 * everywhere, or their password changed).
 *
 * The user is read from the database on every call: a token alone never grants
 * access.
 */
export async function resolveAdminFromToken(
  token: string | null | undefined,
  options: TokenOptions = {},
): Promise<AdminUser | null> {
  const claims = await verifySessionToken(token, options);
  if (!claims) return null;
  const admin = await findAdminById(claims.adminId);
  if (!admin || !admin.isActive) return null;
  if (admin.sessionVersion !== claims.sessionVersion) return null;
  return admin;
}
