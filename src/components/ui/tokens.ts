// Colour tokens as data. This module mirrors the `@theme` block and the two surface
// classes in src/app/globals.css: tests/unit/design reads both and fails when they
// drift apart, and checks every pair below against WCAG 2.2 AA.

/** The palette. Each hue is named after the material on the property it was taken from. */
export const palette = {
  // The ridge and the canopy.
  'forest-975': '#09110d',
  'forest-950': '#0d1712',
  'forest-900': '#13231b',
  'forest-800': '#1c3528',
  'forest-700': '#264a36',
  'forest-600': '#2f5a41',
  'forest-500': '#47795c',
  'forest-400': '#6f9c82',
  'forest-300': '#9dbdaa',
  'forest-200': '#c6d9cd',
  'forest-100': '#e3ede6',
  // Bamboo culms, and lamplight on them.
  'bamboo-900': '#3a2f0a',
  'bamboo-800': '#5a480c',
  'bamboo-700': '#6f5a10',
  'bamboo-600': '#a3861f',
  'bamboo-500': '#c5a332',
  'bamboo-400': '#d4b853',
  'bamboo-300': '#e2cb7c',
  'bamboo-200': '#eedfa9',
  'bamboo-100': '#f7efd3',
  // Roof tiles.
  'terracotta-900': '#3a1c12',
  'terracotta-800': '#6f311c',
  'terracotta-700': '#934429',
  'terracotta-600': '#b0563a',
  'terracotta-500': '#c66f52',
  'terracotta-300': '#e6a993',
  'terracotta-200': '#f0c9ba',
  'terracotta-100': '#f7e2d9',
  // Red earth.
  'laterite-700': '#7a3f27',
  // Villa walls and paving stone.
  'plaster-0': '#fffdf8',
  'plaster-50': '#f7f3ea',
  'plaster-100': '#f0eadc',
  'plaster-200': '#e6dcc8',
  'plaster-300': '#d4c7ad',
  'plaster-400': '#b3a68a',
  'plaster-500': '#857d68',
  // The sky after sunset.
  'dusk-900': '#191a2c',
  'dusk-800': '#262640',
  'dusk-700': '#3b3558',
  'dusk-600': '#5b5078',
  'dusk-400': '#8d7fa6',
  'dusk-300': '#ada2c2',
  'dusk-200': '#cbc3da',
  'dusk-100': '#e9e5f0',
  // Green-greys for quiet text: lichen on stone.
  'lichen-700': '#3f4d44',
  'lichen-600': '#56625a',
  'lichen-500': '#6f7d72',
  'lichen-400': '#8a988c',
  'lichen-300': '#b7c2b6',
} as const;

export type PaletteToken = keyof typeof palette;

export const SURFACES = ['day', 'night'] as const;
export type SurfaceName = (typeof SURFACES)[number];

export const SEMANTIC_TOKENS = [
  'ground',
  'raised',
  'sunken',
  'ink',
  'ink-muted',
  'ink-subtle',
  'line',
  'line-strong',
  'accent',
  'accent-strong',
  'action',
  'action-hover',
  'on-action',
  'focus',
  'focus-halo',
  'info',
  'info-soft',
  'success',
  'success-soft',
  'warning',
  'warning-soft',
  'danger',
  'danger-soft',
  'tile',
] as const;

export type SemanticToken = (typeof SEMANTIC_TOKENS)[number];

/**
 * What each semantic token resolves to on the two surfaces. `day` is also the
 * default of the page (`:root`); `.surface-night` and `.surface-day` re-point them.
 */
export const surfaces: Record<SurfaceName, Record<SemanticToken, PaletteToken>> = {
  day: {
    ground: 'plaster-50',
    raised: 'plaster-0',
    sunken: 'plaster-100',
    ink: 'forest-950',
    'ink-muted': 'lichen-700',
    'ink-subtle': 'lichen-600',
    line: 'plaster-300',
    'line-strong': 'plaster-500',
    accent: 'forest-600',
    'accent-strong': 'forest-800',
    action: 'forest-800',
    'action-hover': 'forest-700',
    'on-action': 'plaster-50',
    focus: 'forest-800',
    'focus-halo': 'plaster-0',
    info: 'dusk-700',
    'info-soft': 'dusk-100',
    success: 'forest-700',
    'success-soft': 'forest-100',
    warning: 'bamboo-800',
    'warning-soft': 'bamboo-100',
    danger: 'terracotta-700',
    'danger-soft': 'terracotta-100',
    tile: 'terracotta-600',
  },
  night: {
    ground: 'forest-950',
    raised: 'forest-900',
    sunken: 'forest-975',
    ink: 'plaster-50',
    'ink-muted': 'lichen-300',
    'ink-subtle': 'lichen-400',
    line: 'forest-800',
    'line-strong': 'lichen-500',
    accent: 'bamboo-300',
    'accent-strong': 'bamboo-200',
    action: 'bamboo-300',
    'action-hover': 'bamboo-200',
    'on-action': 'forest-950',
    focus: 'bamboo-300',
    'focus-halo': 'forest-950',
    info: 'dusk-200',
    'info-soft': 'dusk-800',
    success: 'forest-200',
    'success-soft': 'forest-800',
    warning: 'bamboo-200',
    'warning-soft': 'bamboo-900',
    danger: 'terracotta-300',
    'danger-soft': 'terracotta-900',
    tile: 'terracotta-500',
  },
};

/** WCAG 2.2 AA thresholds: body text, and large text or the edges of controls. */
export const AA_TEXT = 4.5;
export const AA_NON_TEXT = 3;

export interface ContrastPair {
  surface: SurfaceName;
  foreground: SemanticToken;
  background: SemanticToken;
  /** 4.5 for text, 3 for control borders and focus rings. */
  minimum: typeof AA_TEXT | typeof AA_NON_TEXT;
  /** Where the pair is used. */
  use: string;
}

const TEXT_ON_GROUNDS: ReadonlyArray<[SemanticToken, string]> = [
  ['ink', 'Body text and headings'],
  ['ink-muted', 'Secondary text, leads, captions'],
  ['ink-subtle', 'Hints, metadata, placeholder text'],
  ['accent', 'Links, eyebrows, quiet buttons'],
  ['accent-strong', 'Links on hover'],
  ['info', 'Information text'],
  ['success', 'Success text'],
  ['warning', 'Warning text'],
  ['danger', 'Error text under a field'],
];

const GROUNDS: readonly SemanticToken[] = ['ground', 'raised', 'sunken'];

const STATUS_PAIRS: ReadonlyArray<[SemanticToken, SemanticToken, string]> = [
  ['info', 'info-soft', 'Information notice and badge'],
  ['success', 'success-soft', 'Success notice and badge'],
  ['warning', 'warning-soft', 'Warning notice and badge'],
  ['danger', 'danger-soft', 'Error notice and badge'],
  ['ink', 'info-soft', 'Body text inside an information notice'],
  ['ink', 'success-soft', 'Body text inside a success notice'],
  ['ink', 'warning-soft', 'Body text inside a warning notice'],
  ['ink', 'danger-soft', 'Body text inside an error notice'],
];

function pairsFor(surface: SurfaceName): ContrastPair[] {
  const pairs: ContrastPair[] = [];
  for (const [foreground, use] of TEXT_ON_GROUNDS) {
    for (const background of GROUNDS) {
      pairs.push({ surface, foreground, background, minimum: AA_TEXT, use });
    }
  }
  pairs.push(
    {
      surface,
      foreground: 'on-action',
      background: 'action',
      minimum: AA_TEXT,
      use: 'Primary button label',
    },
    {
      surface,
      foreground: 'on-action',
      background: 'action-hover',
      minimum: AA_TEXT,
      use: 'Primary button label on hover',
    },
  );
  for (const [foreground, background, use] of STATUS_PAIRS) {
    pairs.push({ surface, foreground, background, minimum: AA_TEXT, use });
  }
  for (const background of ['ground', 'raised'] as const) {
    pairs.push(
      {
        surface,
        foreground: 'line-strong',
        background,
        minimum: AA_NON_TEXT,
        use: 'Border of inputs, checkboxes and secondary buttons',
      },
      {
        surface,
        foreground: 'focus',
        background,
        minimum: AA_NON_TEXT,
        use: 'Focus ring',
      },
      {
        surface,
        foreground: 'tile',
        background,
        minimum: AA_NON_TEXT,
        use: 'Roof-tile accents: the eave mark, list markers, quote rule',
      },
    );
  }
  pairs.push({
    surface,
    foreground: 'focus',
    background: 'focus-halo',
    minimum: AA_NON_TEXT,
    use: 'Focus ring against its own halo (over photographs)',
  });
  return pairs;
}

/** Every text and control pair the system defines, on both surfaces. */
export const contrastPairs: readonly ContrastPair[] = SURFACES.flatMap(pairsFor);

export interface FixedContrastPair {
  foreground: PaletteToken;
  background: PaletteToken;
  minimum: typeof AA_TEXT | typeof AA_NON_TEXT;
  use: string;
}

/** Pairs that do not change with the surface. */
export const fixedContrastPairs: readonly FixedContrastPair[] = [
  {
    foreground: 'forest-950',
    background: 'bamboo-300',
    minimum: AA_TEXT,
    use: 'Selected text; skip link',
  },
  {
    foreground: 'plaster-50',
    background: 'dusk-900',
    minimum: AA_TEXT,
    use: 'Text on the dusk band',
  },
  {
    foreground: 'bamboo-300',
    background: 'dusk-900',
    minimum: AA_TEXT,
    use: 'Accent text on the dusk band',
  },
  {
    foreground: 'plaster-50',
    background: 'terracotta-700',
    minimum: AA_TEXT,
    use: 'Text on a roof-tile fill',
  },
  {
    foreground: 'plaster-50',
    background: 'forest-950',
    minimum: AA_TEXT,
    use: 'Logo and navigation in the header and footer',
  },
  {
    foreground: 'bamboo-300',
    background: 'forest-950',
    minimum: AA_TEXT,
    use: 'Logo sprig and "Homestay" on night',
  },
  {
    foreground: 'bamboo-700',
    background: 'plaster-50',
    minimum: AA_TEXT,
    use: 'Logo sprig and "Homestay" on day',
  },
  {
    foreground: 'bamboo-700',
    background: 'plaster-200',
    minimum: AA_TEXT,
    use: 'Bamboo text on paving stone',
  },
];

function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of a `#rrggbb` colour (WCAG 2.x definition). */
export function relativeLuminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match?.[1]) {
    throw new Error(`Expected a colour written as #rrggbb, received "${hex}".`);
  }
  const value = Number.parseInt(match[1], 16);
  const red = channel((value >> 16) & 0xff);
  const green = channel((value >> 8) & 0xff);
  const blue = channel(value & 0xff);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export function contrastRatio(first: string, second: string): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/** The hex value a semantic token has on a surface. */
export function resolve(surface: SurfaceName, token: SemanticToken): string {
  return palette[surfaces[surface][token]];
}
