import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { describeChannel, getAdapter } from '@/lib/channels/registry';
import {
  CHANNEL_CODES,
  OTA_CHANNEL_CODES,
  isChannelCode,
  isOtaChannelCode,
} from '@/lib/channels/types';

describe('channel registry in Phase 1', () => {
  it('has no adapter for any channel', () => {
    for (const code of CHANNEL_CODES) expect(getAdapter(code)).toBeNull();
    expect(getAdapter('airbnb')).toBeNull();
    expect(getAdapter('makemytrip')).toBeNull();
  });

  it('answers null for names that are not channels, including object built-ins', () => {
    for (const code of [
      '',
      'booking_com',
      'constructor',
      'toString',
      '__proto__',
      'hasOwnProperty',
    ]) {
      expect(getAdapter(code)).toBeNull();
    }
  });

  it('describes an online travel agency as "Not connected"', () => {
    const status = describeChannel({ kind: 'ota' });
    expect(status.connection).toBe('not_connected');
    expect(status.statusLabel).toBe('Not connected');
    expect(status.statusNote).toMatch(/Nothing is sent to or read from this channel/);
  });

  it('describes the other channels as needing no connection', () => {
    expect(describeChannel({ kind: 'direct' })).toMatchObject({
      connection: 'not_applicable',
      statusLabel: 'No connection needed',
    });
    expect(describeChannel({ kind: 'offline' })).toMatchObject({
      connection: 'not_applicable',
      statusLabel: 'No connection needed',
    });
  });

  it('knows the seven channel codes and which two are travel agencies', () => {
    expect([...CHANNEL_CODES].sort()).toEqual([
      'airbnb',
      'direct_website',
      'makemytrip',
      'other',
      'phone',
      'walk_in',
      'whatsapp',
    ]);
    expect([...OTA_CHANNEL_CODES]).toEqual(['airbnb', 'makemytrip']);
    expect(isChannelCode('whatsapp')).toBe(true);
    expect(isChannelCode('expedia')).toBe(false);
    expect(isOtaChannelCode('airbnb')).toBe(true);
    expect(isOtaChannelCode('phone')).toBe(false);
  });
});

describe('the channels folder keeps its Phase 1 promises', () => {
  const folder = join(process.cwd(), 'src', 'lib', 'channels');
  const sources = readdirSync(folder)
    .filter((file) => file.endsWith('.ts'))
    .map((file) => ({ file, code: readFileSync(join(folder, file), 'utf8') }));
  // Comments may talk about these things; code may not do them.
  const withoutComments = (code: string) =>
    code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('contains the modules the contract names', () => {
    expect(sources.map((source) => source.file).sort()).toEqual([
      'availability-provider.ts',
      'calendar-sync.ts',
      'date-only.ts',
      'ical.ts',
      'reconcile.ts',
      'registry.ts',
      'sync-log.ts',
      'types.ts',
    ]);
  });

  it('performs no network request', () => {
    for (const { file, code } of sources) {
      const body = withoutComments(code);
      expect(body, file).not.toMatch(
        /\bfetch\s*\(|node:https?|node:net|node:dgram|XMLHttpRequest|WebSocket|undici|axios/,
      );
    }
  });

  it('never writes a channel connection status, and never says "connected" as a state', () => {
    for (const { file, code } of sources) {
      const body = withoutComments(code);
      expect(body, file).not.toMatch(/connection_status\s*=/);
      expect(body, file).not.toMatch(/update\s+app\.channels\b/i);
      expect(body, file).not.toMatch(/['"`]connected['"`]/);
      expect(body, file).not.toMatch(/['"`]Connected['"`]/);
    }
  });
});
