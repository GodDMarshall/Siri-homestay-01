import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AA_NON_TEXT,
  AA_TEXT,
  SEMANTIC_TOKENS,
  SURFACES,
  contrastPairs,
  contrastRatio,
  fixedContrastPairs,
  palette,
  relativeLuminance,
  resolve,
  surfaces,
  type PaletteToken,
} from '@/components/ui/tokens';

const CSS = readFileSync(path.join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8');

/** The body of the first block that starts with `opener`, e.g. "@utility surface-night". */
function block(opener: string): string {
  const start = CSS.indexOf(`${opener} {`);
  if (start === -1) throw new Error(`globals.css has no "${opener}" block.`);
  const open = CSS.indexOf('{', start);
  const close = CSS.indexOf('\n}', open);
  return CSS.slice(open + 1, close);
}

/** `--color-<name>: <value>;` declarations of a block, by name. */
function colourDeclarations(body: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of body.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/g)) {
    const [, name, value] = match;
    if (name && value) found.set(name, value.trim());
  }
  return found;
}

const theme = colourDeclarations(block('@theme static'));

describe('contrast helpers', () => {
  it('measures black on white as 21:1 and a colour on itself as 1:1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#2f5a41', '#2f5a41')).toBeCloseTo(1, 5);
  });

  it('matches a published reference value', () => {
    // #767676 on white is the well-known "just passes AA" grey.
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#000000')).toBe(0);
  });

  it('refuses anything that is not #rrggbb', () => {
    expect(() => relativeLuminance('#fff')).toThrow(/#rrggbb/);
    expect(() => relativeLuminance('rgb(0 0 0)')).toThrow(/#rrggbb/);
  });
});

describe('palette', () => {
  it('holds only six-digit hex colours', () => {
    for (const [token, hex] of Object.entries(palette)) {
      expect(hex, token).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('keeps the anchor colours of the identity (docs/ARCHITECTURE.md, section 10)', () => {
    expect(palette['forest-950']).toBe('#0d1712');
    expect(palette['forest-800']).toBe('#1c3528');
    expect(palette['forest-600']).toBe('#2f5a41');
    expect(palette['bamboo-500']).toBe('#c5a332');
    expect(palette['bamboo-300']).toBe('#e2cb7c');
    expect(palette['terracotta-600']).toBe('#b0563a');
    expect(palette['laterite-700']).toBe('#7a3f27');
    expect(palette['plaster-50']).toBe('#f7f3ea');
    expect(palette['plaster-200']).toBe('#e6dcc8');
    expect(palette['dusk-900']).toBe('#191a2c');
    expect(palette['dusk-400']).toBe('#8d7fa6');
  });
});

describe('globals.css mirrors the tokens module', () => {
  it('declares every palette colour with the same hex value', () => {
    for (const [token, hex] of Object.entries(palette)) {
      expect(theme.get(token), `--color-${token}`).toBe(hex);
    }
  });

  it('declares no palette colour that the tokens module does not know', () => {
    const known = new Set<string>([
      ...Object.keys(palette),
      ...SEMANTIC_TOKENS,
      'white',
      'black',
      '*',
    ]);
    const cssNames = [...theme.keys()];
    expect(cssNames.length).toBeGreaterThan(0);
    for (const name of cssNames) {
      expect(known.has(name), `--color-${name} is in globals.css only`).toBe(true);
    }
  });

  it('removes the default Tailwind palette', () => {
    expect(block('@theme static')).toMatch(/--color-\*:\s*initial;/);
  });

  it('gives the page the day mapping by default', () => {
    for (const token of SEMANTIC_TOKENS) {
      expect(theme.get(token), `--color-${token}`).toBe(`var(--color-${surfaces.day[token]})`);
    }
  });

  it.each(SURFACES)('maps every semantic token in .surface-%s as the module says', (surface) => {
    const declared = colourDeclarations(block(`@utility surface-${surface}`));
    expect([...declared.keys()].sort()).toEqual([...SEMANTIC_TOKENS].sort());
    for (const token of SEMANTIC_TOKENS) {
      expect(declared.get(token), `${surface} ${token}`).toBe(
        `var(--color-${surfaces[surface][token]})`,
      );
    }
  });

  it('points every semantic token at a colour that exists', () => {
    for (const surface of SURFACES) {
      for (const token of SEMANTIC_TOKENS) {
        const target: PaletteToken = surfaces[surface][token];
        expect(palette[target], `${surface} ${token}`).toBeDefined();
      }
    }
  });
});

describe('WCAG 2.2 AA contrast', () => {
  it('covers body text, quiet text, links, status text and controls on both surfaces', () => {
    for (const surface of SURFACES) {
      const pairs = contrastPairs.filter((pair) => pair.surface === surface);
      const has = (foreground: string, background: string) =>
        pairs.some((pair) => pair.foreground === foreground && pair.background === background);
      for (const ground of ['ground', 'raised', 'sunken']) {
        for (const text of ['ink', 'ink-muted', 'ink-subtle', 'accent', 'danger']) {
          expect(has(text, ground), `${surface}: ${text} on ${ground}`).toBe(true);
        }
      }
      expect(has('on-action', 'action')).toBe(true);
      expect(has('on-action', 'action-hover')).toBe(true);
      expect(has('focus', 'ground')).toBe(true);
      expect(has('line-strong', 'ground')).toBe(true);
    }
  });

  it.each(
    contrastPairs.map((pair) => ({
      ...pair,
      name: `${pair.surface}: ${pair.foreground} on ${pair.background}`,
    })),
  )('$name meets $minimum:1', (pair) => {
    const ratio = contrastRatio(
      resolve(pair.surface, pair.foreground),
      resolve(pair.surface, pair.background),
    );
    expect(ratio).toBeGreaterThanOrEqual(pair.minimum);
  });

  it.each(
    fixedContrastPairs.map((pair) => ({
      ...pair,
      name: `${pair.foreground} on ${pair.background}`,
    })),
  )('$name meets $minimum:1', (pair) => {
    const ratio = contrastRatio(palette[pair.foreground], palette[pair.background]);
    expect(ratio).toBeGreaterThanOrEqual(pair.minimum);
  });

  it('asks 4.5:1 of every text pair and never less than 3:1 of anything', () => {
    for (const pair of [...contrastPairs, ...fixedContrastPairs]) {
      expect([AA_TEXT, AA_NON_TEXT]).toContain(pair.minimum);
    }
    const textTokens = ['ink', 'ink-muted', 'ink-subtle', 'accent', 'on-action', 'danger'];
    for (const pair of contrastPairs) {
      if (textTokens.includes(pair.foreground)) expect(pair.minimum).toBe(AA_TEXT);
    }
  });

  it('keeps the two surfaces true opposites: light ground by day, dark ground by night', () => {
    expect(relativeLuminance(resolve('day', 'ground'))).toBeGreaterThan(0.8);
    expect(relativeLuminance(resolve('night', 'ground'))).toBeLessThan(0.02);
  });
});

describe('motion safety', () => {
  it('neutralises transitions and animations for reduced motion and for the visitor switch', () => {
    const reducedMotion = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reducedMotion).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(reducedMotion).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
    const still = CSS.slice(CSS.indexOf("html[data-motion='still']"));
    expect(still).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(still).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
    expect(still).toMatch(/scroll-behavior:\s*auto\s*!important/);
  });

  it('defines the one easing curve of the identity', () => {
    expect(block('@theme static')).toMatch(/--ease-walk:\s*cubic-bezier\(0\.22, 1, 0\.36, 1\);/);
  });
});
