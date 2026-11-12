import { describe, expect, it } from 'vitest';
import {
  MIN_PASSWORD_LENGTH,
  generatePassword,
  hashPassword,
  passwordNeedsRehash,
  passwordProblem,
  verifyAgainstDummy,
  verifyPassword,
} from '@/lib/auth/password';

const PASSWORD = 'coffee pepper ridge 1930';

describe('password hashing', () => {
  it('verifies the password it hashed', async () => {
    const stored = await hashPassword(PASSWORD);
    expect(await verifyPassword(PASSWORD, stored)).toBe(true);
  });

  it('stores a self-describing scrypt hash with its parameters and salt', async () => {
    const stored = await hashPassword(PASSWORD);
    expect(stored).toMatch(/^\$scrypt\$ln=15,r=8,p=3\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{86}$/);
    expect(stored).not.toContain(PASSWORD);
  });

  it('uses a fresh salt every time', async () => {
    const [first, second] = await Promise.all([hashPassword(PASSWORD), hashPassword(PASSWORD)]);
    expect(first).not.toBe(second);
    expect(await verifyPassword(PASSWORD, first)).toBe(true);
    expect(await verifyPassword(PASSWORD, second)).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const stored = await hashPassword(PASSWORD);
    expect(await verifyPassword('coffee pepper ridge 1931', stored)).toBe(false);
    expect(await verifyPassword(PASSWORD.toUpperCase(), stored)).toBe(false);
    expect(await verifyPassword('', stored)).toBe(false);
  });

  it('treats the same password in two Unicode forms as one', async () => {
    // "é" as one code point, and as "e" followed by a combining accent.
    const stored = await hashPassword('caf\u00e9 au lait at dawn');
    expect(await verifyPassword('cafe\u0301 au lait at dawn', stored)).toBe(true);
  });

  it('verifies a hash made with other parameters, read from the hash itself', async () => {
    // Made with N = 2^10, r = 8, p = 1 and a 32-byte key: weaker than today's default.
    const { scryptSync } = await import('node:crypto');
    const salt = Buffer.from('0123456789abcdef');
    const key = scryptSync(PASSWORD, salt, 32, { N: 1024, r: 8, p: 1 });
    const strip = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');
    const stored = `$scrypt$ln=10,r=8,p=1$${strip(salt)}$${strip(key)}`;

    expect(await verifyPassword(PASSWORD, stored)).toBe(true);
    expect(await verifyPassword('not the password', stored)).toBe(false);
    expect(passwordNeedsRehash(stored)).toBe(true);
    expect(passwordNeedsRehash(await hashPassword(PASSWORD))).toBe(false);
  });

  it.each([
    ['an empty string', ''],
    ['a plain password', PASSWORD],
    ['another scheme', '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA'],
    ['missing parts', '$scrypt$ln=15,r=8,p=3$c2FsdHNhbHRzYWx0'],
    ['too many parts', '$scrypt$ln=15,r=8,p=3$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaA$extra'],
    [
      'parameters that are not numbers',
      '$scrypt$ln=x,r=8,p=3$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaA',
    ],
    [
      'a cost far beyond the limit',
      '$scrypt$ln=40,r=8,p=3$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaA',
    ],
    ['a salt that is not base64', '$scrypt$ln=15,r=8,p=3$not*base64!$aGFzaGhhc2hoYXNoaGFzaA'],
    ['a salt that is too short', '$scrypt$ln=15,r=8,p=3$c2FsdA$aGFzaGhhc2hoYXNoaGFzaA'],
    ['a hash that is too short', '$scrypt$ln=15,r=8,p=3$c2FsdHNhbHRzYWx0$aGFzaA'],
  ])('never matches and never throws for %s', async (_label, stored) => {
    await expect(verifyPassword(PASSWORD, stored)).resolves.toBe(false);
    expect(passwordNeedsRehash(stored)).toBe(true);
  });

  it('refuses to hash an empty password', async () => {
    await expect(hashPassword('')).rejects.toThrow();
  });

  it('answers false for the dummy check, whatever is typed', async () => {
    expect(await verifyAgainstDummy(PASSWORD)).toBe(false);
    expect(await verifyAgainstDummy('')).toBe(false);
  });
});

describe('password strength rule', () => {
  it(`asks for at least ${MIN_PASSWORD_LENGTH} characters`, () => {
    expect(passwordProblem('elevenchars')).toMatch(/at least 12 characters/);
    expect(passwordProblem('twelve chars')).toBeNull();
  });

  it('counts characters, not bytes', () => {
    // Twelve Kannada letters are twelve characters although they are 36 bytes.
    expect(passwordProblem('ಅಆಇಈಉಊಋಎಏಐಒಓ')).toBeNull();
  });

  it('refuses very long input, a single repeated character and the email itself', () => {
    expect(passwordProblem('a'.repeat(201))).toMatch(/at most 200/);
    expect(passwordProblem('aaaaaaaaaaaaaaaa')).toMatch(/wider mix/);
    expect(passwordProblem('Owner@Example.com ', { email: 'owner@example.com' })).toMatch(
      /not your email/,
    );
  });
});

describe('generated passwords', () => {
  it('are long, readable and pass the strength rule', () => {
    const password = generatePassword();
    expect(password).toMatch(/^[a-hj-km-np-z2-9]{5}(-[a-hj-km-np-z2-9]{5}){3}$/);
    expect(passwordProblem(password)).toBeNull();
  });

  it('do not repeat', () => {
    const many = new Set(Array.from({ length: 200 }, () => generatePassword()));
    expect(many.size).toBe(200);
  });
});
