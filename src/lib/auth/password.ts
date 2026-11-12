// Password hashing for dashboard users.
//
// This module deliberately has no `import 'server-only'` and imports nothing
// from Next.js or from src/lib/env: the command-line scripts
// (scripts/admin-create.ts, scripts/lib/dev-admin.ts) run under tsx outside
// Next.js and must produce exactly the hashes the site verifies. It uses
// node:crypto, so it cannot end up in a browser bundle unnoticed.
//
// Stored format (PHC string, self-describing so the cost can be raised later
// without invalidating existing hashes):
//
//   $scrypt$ln=15,r=8,p=3$<salt, base64 without padding>$<hash, base64 without padding>
//
// `ln` is log2 of the scrypt cost N.
import { randomBytes, randomInt, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 200;
/** Longer input than this is refused before any hashing work is done. */
const MAX_INPUT_UNITS = 1024;

/** Cost used for new hashes: N = 2^15, r = 8, p = 3 (about 32 MiB and a quarter of a second). */
const CURRENT = { ln: 15, r: 8, p: 3 } as const;
const SALT_BYTES = 16;
const HASH_BYTES = 64;

// Limits accepted when reading a stored hash. They bound the work a corrupted
// or hostile value in the database could cause.
const LIMITS = {
  ln: { min: 10, max: 20 },
  r: { min: 1, max: 32 },
  p: { min: 1, max: 16 },
  salt: { min: 8, max: 64 },
  hash: { min: 16, max: 128 },
} as const;

interface ParsedHash {
  ln: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
}

function derive(password: string, salt: Buffer, length: number, cost: ParsedHash | typeof CURRENT) {
  const N = 2 ** cost.ln;
  const options: ScryptOptions = {
    N,
    r: cost.r,
    p: cost.p,
    // Node's default ceiling (32 MiB) is exactly what N = 2^15, r = 8 needs, so
    // the ceiling is stated: twice the memory scrypt uses for these parameters.
    maxmem: 256 * N * cost.r,
  };
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(normalise(password), salt, length, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/**
 * The same password typed on two keyboards can arrive as different Unicode
 * sequences; NFKC makes them one before hashing and before verifying.
 */
function normalise(password: string): string {
  return password.normalize('NFKC');
}

function encode(bytes: Buffer): string {
  return bytes.toString('base64').replace(/=+$/, '');
}

function decode(text: string, limits: { min: number; max: number }): Buffer | null {
  if (!/^[A-Za-z0-9+/]+$/.test(text)) return null;
  const bytes = Buffer.from(text, 'base64');
  if (encode(bytes) !== text) return null;
  if (bytes.length < limits.min || bytes.length > limits.max) return null;
  return bytes;
}

function within(value: number, limits: { min: number; max: number }): boolean {
  return Number.isInteger(value) && value >= limits.min && value <= limits.max;
}

function parse(stored: string): ParsedHash | null {
  const parts = stored.split('$');
  if (parts.length !== 5) return null;
  const [empty, id, params, saltText, hashText] = parts;
  if (empty !== '' || id !== 'scrypt' || !params || !saltText || !hashText) return null;
  const match = /^ln=(\d{1,2}),r=(\d{1,2}),p=(\d{1,2})$/.exec(params);
  if (!match) return null;
  const ln = Number(match[1]);
  const r = Number(match[2]);
  const p = Number(match[3]);
  if (!within(ln, LIMITS.ln) || !within(r, LIMITS.r) || !within(p, LIMITS.p)) return null;
  const salt = decode(saltText, LIMITS.salt);
  const hash = decode(hashText, LIMITS.hash);
  if (!salt || !hash) return null;
  return { ln, r, p, salt, hash };
}

/**
 * Says what is wrong with a new password, in words for the person choosing it,
 * or returns null when it is acceptable. Length is the rule that matters; the
 * other checks only refuse choices that are no secret at all.
 */
export function passwordProblem(password: string, context: { email?: string } = {}): string | null {
  const characters = Array.from(normalise(password));
  if (characters.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters. A few unrelated words work well.`;
  }
  if (characters.length > MAX_PASSWORD_LENGTH) {
    return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  }
  if (new Set(characters).size < 4) {
    return 'That password repeats only a few characters. Use a wider mix.';
  }
  const email = context.email?.trim().toLowerCase();
  if (email && normalise(password).trim().toLowerCase() === email) {
    return 'Choose a password that is not your email address.';
  }
  return null;
}

/** Hashes a password with a fresh random salt. Check `passwordProblem` first. */
export async function hashPassword(password: string): Promise<string> {
  if (password.length === 0 || password.length > MAX_INPUT_UNITS) {
    throw new Error('Refusing to hash an empty or over-long password.');
  }
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(password, salt, HASH_BYTES, CURRENT);
  return `$scrypt$ln=${CURRENT.ln},r=${CURRENT.r},p=${CURRENT.p}$${encode(salt)}$${encode(hash)}`;
}

/**
 * True when the password matches the stored hash. A stored value that is not a
 * hash in the format above never matches and never throws. The comparison takes
 * the same time whichever byte differs.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;
  if (password.length === 0 || password.length > MAX_INPUT_UNITS) return false;
  const derived = await derive(password, parsed.salt, parsed.hash.length, parsed);
  return derived.length === parsed.hash.length && timingSafeEqual(derived, parsed.hash);
}

/** True when a stored hash was made with a lower cost than new hashes use. */
export function passwordNeedsRehash(stored: string): boolean {
  const parsed = parse(stored);
  if (!parsed) return true;
  return (
    parsed.ln < CURRENT.ln ||
    parsed.r < CURRENT.r ||
    parsed.p < CURRENT.p ||
    parsed.hash.length < HASH_BYTES
  );
}

let dummyHash: Promise<string> | undefined;

/**
 * Spends the time a real verification takes and returns false. Sign-in calls
 * it when no account matches the email, so that the response time does not
 * tell an existing account from a missing one.
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hashPassword(randomBytes(24).toString('base64'));
  await verifyPassword(password.length > 0 ? password : 'x', await dummyHash);
  return false;
}

// Letters and digits that are not mistaken for each other when read aloud or
// copied from a terminal (no 0/o, 1/l/i).
const READABLE = 'abcdefghjkmnpqrstuvwxyz23456789';

/**
 * A random password in groups of five, for example `k7mpq-x2wd9-hnt4c-8rfbe`.
 * Four groups carry about 99 bits of randomness.
 */
export function generatePassword(groups = 4): string {
  if (!Number.isInteger(groups) || groups < 3 || groups > 12) {
    throw new Error('generatePassword: groups must be a whole number from 3 to 12.');
  }
  const parts: string[] = [];
  for (let group = 0; group < groups; group += 1) {
    let part = '';
    for (let index = 0; index < 5; index += 1) {
      part += READABLE.charAt(randomInt(READABLE.length));
    }
    parts.push(part);
  }
  return parts.join('-');
}
