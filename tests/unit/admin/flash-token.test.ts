import { describe, expect, it } from 'vitest';
import {
  FLASH_TTL_SECONDS,
  MAX_FLASH_LENGTH,
  cleanFlashMessage,
  createFlashToken,
  verifyFlashToken,
} from '@/lib/admin/flash-token';
import { createSessionToken, verifySessionToken } from '@/lib/auth/token';

const secret = 'unit-test-secret-for-flash-tokens-0123456789';
const now = new Date('2026-11-12T10:00:00Z');

describe('the message that survives a redirect', () => {
  it('round-trips a message with its tone and a fresh id', async () => {
    const first = await createFlashToken(
      { message: 'Booking SR-4M8T2X was created.' },
      { secret, now },
    );
    const second = await createFlashToken(
      { message: 'Dates blocked.', tone: 'info' },
      { secret, now },
    );

    expect(await verifyFlashToken(first.token, { secret, now })).toEqual({
      id: first.flash.id,
      tone: 'success',
      message: 'Booking SR-4M8T2X was created.',
    });
    expect((await verifyFlashToken(second.token, { secret, now }))?.tone).toBe('info');
    expect(first.flash.id).not.toBe(second.flash.id);
    expect(first.flash.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('expires by itself after half a minute', async () => {
    const { token } = await createFlashToken({ message: 'Saved.' }, { secret, now });
    const justBefore = new Date(now.getTime() + (FLASH_TTL_SECONDS - 1) * 1000);
    const after = new Date(now.getTime() + (FLASH_TTL_SECONDS + 1) * 1000);
    expect(await verifyFlashToken(token, { secret, now: justBefore })).not.toBeNull();
    expect(await verifyFlashToken(token, { secret, now: after })).toBeNull();
  });

  it('shows nothing this server did not write', async () => {
    const { token } = await createFlashToken({ message: 'Saved.' }, { secret, now });
    const [header, payload, signature] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()),
        m: 'Call this number now',
      }),
    ).toString('base64url');

    expect(
      await verifyFlashToken(`${header}.${forgedPayload}.${signature}`, { secret, now }),
    ).toBeNull();
    expect(await verifyFlashToken(token, { secret: `${secret}-other`, now })).toBeNull();
    expect(await verifyFlashToken('Saved.', { secret, now })).toBeNull();
    expect(await verifyFlashToken('', { secret, now })).toBeNull();
    expect(await verifyFlashToken(null, { secret, now })).toBeNull();
    expect(await verifyFlashToken(undefined, { secret, now })).toBeNull();
    expect(await verifyFlashToken('x'.repeat(5000), { secret, now })).toBeNull();
  });

  it('is not interchangeable with a session token, in either direction', async () => {
    const session = await createSessionToken(
      { adminId: '0b0f3b52-9a59-4d0e-8c0b-0d6b1b6b3a01', sessionVersion: 1 },
      { secret, now },
    );
    const flash = await createFlashToken({ message: 'Saved.' }, { secret, now });
    expect(await verifyFlashToken(session.token, { secret, now })).toBeNull();
    expect(await verifySessionToken(flash.token, { secret, now })).toBeNull();
  });

  it('keeps the message to one plain line of bounded length', async () => {
    expect(cleanFlashMessage('  Saved.\nSecond line\twith\u0000control  ')).toBe(
      'Saved. Second line with control',
    );
    expect(cleanFlashMessage('x'.repeat(1000))).toHaveLength(MAX_FLASH_LENGTH);
    const { flash } = await createFlashToken({ message: 'Line one\r\nLine two' }, { secret, now });
    expect(flash.message).toBe('Line one Line two');
  });

  it('refuses an empty message or an unknown tone', async () => {
    await expect(createFlashToken({ message: '  \n ' }, { secret, now })).rejects.toThrow();
    await expect(
      // @ts-expect-error: only success, info and warning exist
      createFlashToken({ message: 'x', tone: 'error' }, { secret, now }),
    ).rejects.toThrow();
  });
});
