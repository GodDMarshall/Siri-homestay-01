// The browser must never receive the photograph manifest (56 KB): a client component under
// src/components/stay may not import it, directly or through a module that does.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FOLDER = join(process.cwd(), 'src/components/stay');
/** Modules of this folder that read the manifest and therefore stay on the server. */
const SERVER_ONLY_MODULES = ['./journey', './room-doors', './room-scenes'];

const sources = readdirSync(FOLDER)
  .filter((name) => /\.tsx?$/.test(name))
  .map((name) => ({ name, text: readFileSync(join(FOLDER, name), 'utf8') }));

function importsOf(text: string): string[] {
  return [...text.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1] ?? '');
}

describe('client components of the Stay pages', () => {
  const clients = sources.filter((source) => /^'use client';/.test(source.text));

  it('exist and are few', () => {
    expect(clients.map((source) => source.name).sort()).toEqual([
      'hero-settle.tsx',
      'view-switch.tsx',
    ]);
  });

  it.each(clients)('$name does not bring the photograph manifest into the browser', ({ text }) => {
    for (const specifier of importsOf(text)) {
      expect(specifier).not.toMatch(/@\/content\/media/);
      expect(specifier).not.toMatch(/@\/content\/rooms/);
      expect(SERVER_ONLY_MODULES).not.toContain(specifier);
    }
  });

  it('the module they share has no imports at all', () => {
    const timing = sources.find((source) => source.name === 'timing.ts');
    expect(timing).toBeDefined();
    expect(importsOf(timing?.text ?? 'x')).toEqual([]);
  });

  it('the pages have no loading file, so the address changes only when the room exists', () => {
    const route = join(process.cwd(), 'src/app/(site)/stay');
    const files = readdirSync(route, { recursive: true }).map(String);
    expect(files.some((file) => /(^|[\\/])loading\.[jt]sx?$/.test(file))).toBe(false);
  });
});
